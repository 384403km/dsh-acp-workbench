import test from 'node:test'
import assert from 'node:assert/strict'
import { foldProgress, foldTokenUsage, foldTrace } from '../lib/progress.js'
import { recoverRemoteSessionId } from '../lib/bindings.js'
import { latestInput } from '../lib/direct-acp.js'

const events = [
  { type: 'turn/start', time: 1, data: { turn: 4 } },
  { type: 'step/start', time: 2, data: { turn: 4, step: 1 } },
  { type: 'tool/call', time: 3, data: { callId: 'call-123', name: 'product_submit', arguments: '{"task":"review"}' } },
  { type: 'tool/result', time: 4, data: { message: { id: 'not-the-answer', toolCallId: 'call-123',
    content: [{ type: 'text', text: 'ok\nPRODUCT_SESSION:codex:thread-123' }] } } },
  { type: 'assistant/message', time: 5, data: { usage: { inputTokens: 20, outputTokens: 7, cacheReadTokens: 3 },
    message: { content: [{ type: 'text', text: 'done' }] } } },
  { type: 'turn/end', time: 6, data: { turn: 4, reason: { kind: 'completed' } } },
]

test('fold a modern DSH snapshot with JSON tool arguments and camelCase usage', () => {
  const session = { snapshotEvents: () => events }
  const fold = foldProgress(session)
  assert.equal(fold?.turn, 4)
  assert.equal(fold.stepCount, 1)
  assert.equal(fold.lastTask, 'review')
  assert.equal(fold.lastAnswer, 'done')
  assert.equal(fold.remoteSessionId, 'thread-123')
  assert.equal(fold.lastActivityAt, 6)
  assert.equal(foldTrace(session)[2].brief, 'product_submit: review')
  assert.deepEqual(foldTokenUsage(session), { inputTokens: 20, outputTokens: 7, cacheReadInputTokens: 3 })
})

test('fold real tool content rather than an internal message ID; malformed calls do not throw', () => {
  const session = { events: [...events.slice(0, 4), { type: 'tool/call', data: {
    name: 'product_submit', arguments: 'broken',
  } }] }
  assert.equal(foldProgress(session).lastAnswer, 'ok\nPRODUCT_SESSION:codex:thread-123')
  assert.equal(foldProgress(session).lastTask, 'review')
  assert.doesNotThrow(() => foldTrace(session))
})

test('legacy event payloads, blocks and usage remain readable', () => {
  const session = { events: [
    { type: 'turn/start', timestamp: 1, payload: { turn: 2 } },
    { type: 'tool/call', timestamp: 2, payload: { name: 'product_submit', args: { task: 'work' } } },
    { type: 'assistant/message', timestamp: 3, payload: { message: {
      content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }],
      usage: { input_tokens: 4, output_tokens: 5, cache_read_input_tokens: 1 },
    } } },
  ] }
  assert.equal(foldProgress(session).lastAnswer, 'a\nb')
  assert.equal(foldProgress(session).lastTask, 'work')
  assert.equal(foldTrace(session)[1].brief, 'product_submit: work')
  assert.deepEqual(foldTokenUsage(session), { inputTokens: 4, outputTokens: 5, cacheReadInputTokens: 1 })
})

test('an aborted empty turn never borrows the answer from the previous turn', () => {
  const session = { events: [...events,
    { type: 'turn/start', time: 7, data: { turn: 5 } },
    { type: 'turn/end', time: 8, data: { turn: 5, reason: { kind: 'aborted' } } },
  ] }
  assert.equal(foldProgress(session).lastAnswer, undefined)
  assert.equal(foldProgress(session).stopReason, 'aborted')
})

test('unknown or invalid timestamps do not break an otherwise valid trace', () => {
  const session = { events: [null, { type: 'other', time: 'not-a-date' }] }
  assert.equal(foldTrace(session)[0].at, undefined)
})

test('direct ACP tasks come from real user input, not inherited history or injected messages', () => {
  const session = { snapshotEvents: () => events, ownEvents: () => [
    { type: 'turn/start', data: { turn: 9 } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'actual task' }] } },
    { type: 'user/message', data: { source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: 'system text' }] } },
  ] }
  const fold = foldProgress(session)
  assert.equal(fold.lastTask, 'actual task')
  assert.equal(fold.remoteSessionId, undefined)
  assert.equal(fold.lastAnswer, undefined)
})

test('direct DSH send_message is a task, while workspace context and settlement notices are not', () => {
  const message = (seq, kind, text) => ({ type: 'user/message', seq,
    data: { source: { kind }, content: [{ type: 'text', text }] } })
  const session = { ownEvents: () => [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    message(2, 'user', 'first'),
    message(3, 'agent-message', 'follow-up'),
    message(4, 'agent-instructions', 'context'),
    message(5, 'subagent-settled', 'notice'),
  ] }
  assert.deepEqual(latestInput(session, 2), { text: 'follow-up', sequence: 3 })
  assert.throws(() => latestInput(session, 3))
  assert.equal(foldProgress(session).lastTask, 'follow-up')
})

test('recovery uses only the product result footer, not quoted markers or unrelated tools', () => {
  const foreign = 'PRODUCT_SESSION:claude-code:foreign-session'
  const message = { content: [{ type: 'text', text: foreign }] }
  const later = [
    { type: 'user/message', data: message },
    { type: 'assistant/message', data: { message } },
    { type: 'tool/call', data: { name: 'read_file', callId: 'other' } },
    { type: 'tool/result', data: { message: { ...message, toolCallId: 'other' } } },
  ]
  assert.equal(recoverRemoteSessionId({ events: later }), undefined)
  const own = { type: 'tool/result', data: { message: { toolCallId: 'call-123',
    content: [{ type: 'text', text: foreign + '\nPRODUCT_SESSION:codex:own-thread' }] } } }
  const session = { events: [...events.slice(0, 3), own, ...later] }
  assert.deepEqual(recoverRemoteSessionId(session), { product: 'codex', sessionId: 'own-thread' })
  assert.equal(foldProgress({ events: [...events, ...later.slice(-2)] }).lastAnswer, 'done')
})
