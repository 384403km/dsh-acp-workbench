import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { PassThrough } from 'node:stream'
import { createClaudeBridge } from '../lib/bridges/claude.js'
import { createCodexBridge } from '../lib/bridges/codex.js'

// Each test file runs in its own process. Simulate a completely synthetic CLI
// and home directory, including a different user's newer conversation.
function fixture(t, turns, inputs = []) {
  const commands = []
  const saved = []
  const stub = (object, key, fn) => {
    const previous = object[key]
    object[key] = fn
    saved.push(() => { object[key] = previous })
  }
  t.after(() => {
    for (const restore of saved) restore()
    syncBuiltinESMExports()
  })
  stub(os, 'homedir', () => '/mock-home')
  stub(fs, 'readdirSync', () => ['other-session.jsonl'])
  stub(fs, 'statSync', () => ({ mtimeMs: Date.now() }))
  stub(childProcess, 'spawn', (command, argv) => {
    commands.push([command, ...argv].join(' '))
    const { lines, code = 0, abort } = turns.shift()
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      kill: () => { child.emit('close', null, 'SIGTERM'); return true },
    })
    child.stdin.on('data', value => inputs.push(value.toString('utf8')))
    queueMicrotask(() => {
      for (const line of lines) {
        const raw = JSON.stringify(line)
        child.stdout.write(raw.slice(0, 11))
        child.stdout.write(raw.slice(11) + '\n')
      }
      if (abort) abort()
      else child.emit('close', code, null)
    })
    return child
  })
  syncBuiltinESMExports()
  return commands
}

test('Claude never borrows another conversation after an early launch failure', async t => {
  fixture(t, [{ lines: [], code: 1 }])
  const bridge = createClaudeBridge({ command: 'mock-claude' })
  const remote = await bridge.create()
  await assert.rejects(bridge.submit(remote, 'work', undefined, '/synthetic'))
  assert.equal(remote.sessionId, undefined)
  assert.equal(remote.progress.busySince, undefined)
})

test('Claude captures its own init before cancellation and resumes only that ID', async t => {
  const controller = new AbortController()
  const commands = fixture(t, [
    { lines: [{ type: 'system', subtype: 'init', session_id: 'own-session' }], abort: () => controller.abort() },
    { lines: [{ type: 'result', session_id: 'own-session', result: 'ok' }] },
  ])
  const bridge = createClaudeBridge({ command: 'mock-claude' })
  const remote = await bridge.create()
  await assert.rejects(bridge.submit(remote, 'first', controller.signal, '/synthetic'))
  assert.equal(remote.sessionId, 'own-session')
  assert.equal(remote.progress.busySince, undefined)
  assert.deepEqual(await bridge.submit(remote, 'next', undefined, '/synthetic'), { text: 'ok', stopReason: 'completed' })
  assert.match(commands[0], /--output-format stream-json --verbose/)
  assert.match(commands[1], /--resume own-session/)
})

test('Claude accepts a JSON result but not an incomplete stream', async t => {
  fixture(t, [
    { lines: [{ result: 'first', session_id: 'session-a' }] },
    { lines: [{ type: 'system', subtype: 'init', session_id: 'session-a' }] },
  ])
  const bridge = createClaudeBridge({ command: 'mock-claude' })
  const remote = await bridge.create()
  assert.equal((await bridge.submit(remote, 'first')).text, 'first')
  assert.equal(remote.sessionId, 'session-a')
  await assert.rejects(bridge.submit(remote, 'next'))
  assert.equal(remote.progress.busySince, undefined)
})

test('Codex partial text followed by a nonzero exit is not a successful turn', async t => {
  fixture(t, [{ code: 7, lines: [
    { type: 'thread.started', thread_id: 'thread-123' },
    { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } },
  ] }])
  const bridge = createCodexBridge({ command: 'mock-codex' })
  const remote = await bridge.create()
  await assert.rejects(bridge.submit(remote, 'work'), /exited 7/)
  assert.equal(remote.threadId, 'thread-123')
  assert.equal(remote.progress.busySince, undefined)
})

test('Codex cancellation keeps the thread ID, not the partial answer', async t => {
  const controller = new AbortController()
  const commands = fixture(t, [
    { lines: [
      { type: 'thread.started', thread_id: 'thread-123' },
      { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } },
    ], abort: () => controller.abort() },
    { lines: [{ type: 'item.completed', item: { type: 'agent_message', text: 'answer' } }] },
  ])
  const bridge = createCodexBridge({ command: 'mock-codex' })
  const remote = await bridge.create()
  await assert.rejects(bridge.submit(remote, 'work', controller.signal), { name: 'AbortError' })
  assert.equal(remote.threadId, 'thread-123')
  assert.equal(remote.progress.busySince, undefined)
  assert.equal((await bridge.submit(remote, 'again')).text, 'answer')
  assert.match(commands[1], /resume thread-123/)
})

test('aborting before submission does not launch any CLI', async t => {
  const commands = fixture(t, [])
  const bridge = createCodexBridge({ command: 'mock-codex' })
  await assert.rejects(bridge.submit(await bridge.create(), 'work', AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(commands.length, 0)
})

test('structured Codex failures retain their diagnosis instead of generic exit codes', async t => {
  fixture(t, [{ code: 1, lines: [{ type: 'turn.failed', error: { message: 'failed fixture' } }] }])
  const bridge = createCodexBridge({ command: 'mock-codex' })
  await assert.rejects(bridge.submit(await bridge.create(), 'work'), /codex: failed fixture/)
})

test('legacy Codex events still resume a previous thread', async t => {
  const commands = fixture(t, [
    { lines: [{ type: 'thread_started', payload: { thread_id: 'old-thread' } }, { type: 'agent_message', payload: { text: 'old' } }] },
    { lines: [{ type: 'run_result', payload: { result: 'new' } }] },
  ])
  const bridge = createCodexBridge({ command: 'mock-codex' })
  const remote = await bridge.create()
  assert.equal((await bridge.submit(remote, 'one')).text, 'old')
  assert.equal((await bridge.submit(remote, 'two')).text, 'new')
  assert.match(commands[1], /resume old-thread/)
})

test('a mismatched Claude result cannot rebind an existing session', async t => {
  fixture(t, [{ lines: [{ type: 'result', session_id: 'different-id', result: 'unrelated' }] }])
  const bridge = createClaudeBridge({ command: 'mock-claude' })
  const remote = await bridge.reconnect('original-id')
  await assert.rejects(bridge.submit(remote, 'work'), /session ID changed/)
  assert.equal(remote.sessionId, 'original-id')
})

test('both CLIs get the prompt on stdin, including on resume, never as an option', async t => {
  const inputs = []
  const commands = fixture(t, [
    { lines: [{ type: 'result', session_id: 'own-session', result: 'ok' }] },
    { lines: [{ type: 'result', session_id: 'own-session', result: 'ok' }] },
    { lines: [{ type: 'thread.started', thread_id: 'own-thread' }, { type: 'turn.completed' }] },
    { lines: [{ type: 'turn.completed' }] },
  ], inputs)
  const prompt = '--help\n中文\r\n"keep" %TEXT_DEMO%'
  for (const bridge of [createClaudeBridge(), createCodexBridge()]) {
    const remote = await bridge.create()
    await bridge.submit(remote, prompt)
    await bridge.submit(remote, prompt)
  }
  assert.deepEqual(inputs, Array(4).fill(prompt))
  for (const cmd of commands) assert.doesNotMatch(cmd, /--help|TEXT_DEMO/)
  assert.match(commands[1], /--resume own-session/)
  assert.match(commands[2], /--skip-git-repo-check -/)
  assert.match(commands[3], /resume own-thread -/)
})

test('a mismatched Codex stream cannot rebind an existing thread', async t => {
  fixture(t, [{ lines: [{ type: 'thread.started', thread_id: 'wrong-thread' }] }])
  const bridge = createCodexBridge()
  const remote = await bridge.reconnect('own-thread')
  await assert.rejects(bridge.submit(remote, 'work'), /thread ID changed/)
  assert.equal(remote.threadId, 'own-thread')
})

test('Codex recovers a transport retry but not a truncated turn or exit-zero error', async t => {
  fixture(t, [
    { lines: [
      { type: 'turn.started' },
      { type: 'error', message: 'reconnecting' },
      { type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'busy' } },
      { type: 'item.completed', item: { type: 'agent_message', phase: 'final_answer', text: 'done' } },
      { type: 'turn.completed' },
    ] },
    { lines: [{ type: 'turn.started' }, { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } }] },
    { lines: [{ type: 'error', message: 'not recovered' }] },
    { lines: [] },
  ])
  const bridge = createCodexBridge()
  const remote = await bridge.create()
  assert.equal((await bridge.submit(remote, 'work')).text, 'done')
  await assert.rejects(bridge.submit(remote, 'work'), /incomplete turn/)
  await assert.rejects(bridge.submit(remote, 'work'), /not recovered/)
  await assert.rejects(bridge.submit(remote, 'work'), /no final result/)
})
