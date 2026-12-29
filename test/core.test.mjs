import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addressOf,
  archiveConfirmText,
  backendLabel,
  defaultOpenIds,
  deriveStopStatus,
  foldTranscript,
  latestOutputLine,
  normalizeArchivedIds,
  normalizeCatalog,
  partitionCatalog,
  placeInPane,
  providerOf,
  readArchivedIds,
  readWorkbenchState,
  reconcileOpenIds,
  removeFromPanes,
  roleLabel,
  rootSessionId,
  subagentChatAddress,
  updateParentState,
  writeArchivedIds,
  writeWorkbenchState,
} from '../src/core.js'

const catalog = normalizeCatalog([
  { id: 'child-a', mode: 'continuable', label: 'Alpha', createdAt: 10, activity: 'running' },
  { id: 'child-b', mode: 'continuable', label: 'Beta', createdAt: 20, activity: 'inactive' },
  { id: 'child-c', mode: 'one-shot', label: 'Gamma', createdAt: 30, activity: 'inactive' },
  { id: 'external-d', mode: 'external', label: 'Codex', name: 'codex', createdAt: 40, activity: 'inactive' },
])

test('normalizeCatalog keeps local rows, dedupes ids, and labels external rows', () => {
  assert.equal(catalog.length, 4)
  assert.equal(catalog[0].label, 'Alpha')
  assert.equal(catalog[3].label, 'Codex')
  assert.equal(catalog[3].local, false)
  const duplicate = normalizeCatalog([{ id: 'x', mode: 'one-shot' }, { id: 'x', mode: 'continuable' }])
  assert.equal(duplicate.length, 1)
  assert.equal(duplicate[0].label, 'x')
})

test('defaultOpenIds picks two local children and skips external rows', () => {
  assert.deepEqual(defaultOpenIds(catalog), ['child-a', 'child-b'])
  assert.deepEqual(defaultOpenIds(catalog.slice(0, 1)), ['child-a'])
})

test('reconcileOpenIds preserves valid saved panes and seeds only when empty', () => {
  assert.deepEqual(reconcileOpenIds(['child-b'], catalog), ['child-b'])
  assert.deepEqual(reconcileOpenIds(['gone'], catalog), ['child-a', 'child-b'])
  assert.deepEqual(reconcileOpenIds([], catalog), ['child-a', 'child-b'])
})

test('placeInPane appends, focuses existing, and replaces the focused pane', () => {
  assert.deepEqual(placeInPane([], 'a', 0), { openIds: ['a'], focusedPane: 0 })
  assert.deepEqual(placeInPane(['a'], 'b', 0), { openIds: ['a', 'b'], focusedPane: 1 })
  assert.deepEqual(placeInPane(['a', 'b'], 'b', 0), { openIds: ['a', 'b'], focusedPane: 1 })
  assert.deepEqual(placeInPane(['a', 'b'], 'c', 0), { openIds: ['c', 'b'], focusedPane: 0 })
  assert.deepEqual(placeInPane(['a', 'b'], 'c', 1), { openIds: ['a', 'c'], focusedPane: 1 })
  assert.deepEqual(removeFromPanes(['a', 'b'], 'a'), ['b'])
})

test('rootSessionId walks parent facts, survives cycles, and returns the root', () => {
  const facts = {
    'root-1': {},
    'child-1': { parentId: 'root-1' },
    'grand-1': { address: { parentSessionId: 'child-1' } },
    'cycle-a': { parentId: 'cycle-b' },
    'cycle-b': { parentId: 'cycle-a' },
  }
  assert.equal(rootSessionId('root-1', id => facts[id]), 'root-1')
  assert.equal(rootSessionId('grand-1', id => facts[id]), 'root-1')
  assert.equal(rootSessionId('cycle-a', id => facts[id]), 'cycle-a')
  assert.equal(rootSessionId('', id => facts[id]), '')
})

test('addressOf and subagentChatAddress produce the canonical host address', () => {
  assert.deepEqual(addressOf('p', 'c', 'continuable'), {
    parentSessionId: 'p', childSessionId: 'c', mode: 'continuable',
  })
  assert.equal(addressOf('p', 'c', 'external'), 'c')
  assert.equal(
    subagentChatAddress({ parentSessionId: 'p 1', childSessionId: 'c/2', mode: 'one-shot' }),
    'dsh-resource://subagentchat/session/c%2F2?parent=p+1&mode=one-shot',
  )
})

test('storage roundtrip keeps seeded state and rejects corrupt JSON', () => {
  const map = new Map()
  const storage = {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
  }
  let state = readWorkbenchState(storage)
  state = updateParentState(state, 'parent-1', {
    openIds: ['child-a', 'child-b'], focusedPane: 1, activeId: 'child-b', layout: 'focus', seeded: true,
  })
  writeWorkbenchState(storage, state)
  const loaded = readWorkbenchState(storage)
  const row = loaded.byParent['parent-1']
  assert.deepEqual(row.openIds, ['child-a', 'child-b'])
  assert.equal(row.focusedPane, 1)
  assert.equal(row.layout, 'focus')
  assert.equal(row.seeded, true)
  assert.equal(loaded.lastParentId, 'parent-1')

  map.set('dsh.agent-workbench.v1', '{not json')
  assert.deepEqual(readWorkbenchState(storage).byParent, {})
})

test('deriveStopStatus distinguishes a request from the actual end', () => {
  assert.equal(deriveStopStatus({ running: true, stopRequest: null }).key, 'running')
  assert.equal(deriveStopStatus({ running: true, stopRequest: { phase: 'requesting' } }).key, 'stop-requesting')
  const stopping = deriveStopStatus({ running: true, stopRequest: { phase: 'accepted' } })
  assert.equal(stopping.key, 'stopping')
  assert.match(stopping.label, /仍在运行/)
  const stopped = deriveStopStatus({ running: false, stopRequest: { phase: 'accepted' } })
  assert.equal(stopped.key, 'stopped')
  assert.match(stopped.label, /实际结束/)
  assert.equal(deriveStopStatus({ running: false, lastTurnCompleted: true }).key, 'completed')
  assert.equal(deriveStopStatus({ running: false, lastTurnCompleted: false }).key, 'ended-abnormal')
})

test('foldTranscript pairs tool calls and results and keeps live deltas', () => {
  const entries = [
    { type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: {
      id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'do it' }],
    } } },
    { type: 'transient', event: { type: 'assistant/live-chunk', seq: 2, time: 2, data: {
      attemptId: 'a1', turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: 'work' },
    } } },
    { type: 'transient', event: { type: 'assistant/live-chunk', seq: 2, time: 2, data: {
      attemptId: 'a1', turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: 'ing' },
    } } },
    { type: 'event', event: { type: 'assistant/message', seq: 3, time: 3, data: {
      turn: 1, step: 1, stream: [], message: {
        id: 'm1', role: 'assistant', source: { kind: 'model', provider: 'p', model: 'm' },
        content: [
          { type: 'text', text: 'using a tool' },
          { type: 'tool-call', id: 'call-1', name: 'pwsh', arguments: '{"command":"Get-Date"}' },
        ],
      },
    } } },
    { type: 'event', event: { type: 'tool/result', seq: 4, time: 4, data: {
      turn: 1, step: 1, message: {
        id: 'r1', role: 'tool', toolCallId: 'call-1', source: { kind: 'tool', callId: 'call-1' },
        content: [{ type: 'text', text: '2026-01-01' }],
      },
    } } },
    { type: 'event', event: { type: 'turn/end', seq: 5, time: 5, data: { turn: 1, reason: { kind: 'completed' } } } },
  ]
  const folded = foldTranscript(entries)
  const kinds = folded.nodes.map(node => node.kind)
  assert.deepEqual(kinds, ['user', 'tool', 'assistant', 'turn'])
  assert.equal(folded.nodes[1].status, 'done')
  assert.equal(folded.nodes[1].result, '2026-01-01')
  assert.match(folded.nodes[1].summary, /Get-Date/)
  assert.equal(folded.nodes[2].text, 'using a tool')
})

test('foldTranscript bounds the window and tracks truncation', () => {
  const entries = []
  for (let index = 0; index < 30; index += 1) {
    entries.push({ type: 'event', event: { type: 'user/message', seq: index + 1, time: index, data: {
      id: `u${index}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: `m${index}` }],
    } } })
  }
  const folded = foldTranscript(entries, { limit: 10 })
  assert.equal(folded.nodes.length, 10)
  assert.equal(folded.truncated, true)
  assert.equal(folded.nodes[0].text, 'm20')
})

test('archived ids normalize, roundtrip through storage, and split the catalog', () => {
  assert.deepEqual(normalizeArchivedIds(['a', 'a', '', 7, 'b']), ['a', 'b'])
  const map = new Map()
  const storage = {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
  }
  assert.deepEqual(readArchivedIds(storage), [])
  writeArchivedIds(storage, ['child-a', 'child-a', 'child-b'])
  assert.deepEqual(readArchivedIds(storage), ['child-a', 'child-b'])
  map.set('dsh.agent-workbench.archived.v1', '{broken')
  assert.deepEqual(readArchivedIds(storage), [])

  const split = partitionCatalog(catalog, new Set(['child-b']))
  assert.deepEqual(split.active.map(entry => entry.id), ['child-a', 'child-c', 'external-d'])
  assert.deepEqual(split.archived.map(entry => entry.id), ['child-b'])
})

test('role, backend, latest output, and archive copy derive from published facts', () => {
  assert.equal(roleLabel({ id: 'c1', label: 'code-review: inspect the diff' }), 'code-review')
  assert.equal(roleLabel({ id: 'c2', label: 'alpha task' }), 'alpha task')
  assert.equal(roleLabel({ id: 'c3' }), 'c3')
  assert.equal(backendLabel('product-subagents:codex'), 'codex')
  assert.equal(backendLabel('product-subagents:claude-code'), 'claude')
  assert.equal(backendLabel('@scope/acp'), 'acp')
  assert.equal(backendLabel(''), '')
  assert.equal(backendLabel('custom-provider'), 'custom-provider')

  assert.equal(providerOf({ modelSelection: { next: { provider: 'product-subagents:codex' } } }), 'product-subagents:codex')
  assert.equal(providerOf({ modelSelection: { lastUsed: { provider: 'p' } } }), 'p')
  assert.equal(providerOf(undefined), '')

  assert.equal(latestOutputLine({ turnOutline: [
    { turn: 1, response: 'old answer' },
    { turn: 2, response: 'new\nanswer' },
  ] }), 'new answer')
  assert.equal(latestOutputLine({ turnOutline: [{ turn: 1, response: '', prompt: 'do it' }] }), 'do it')
  assert.equal(latestOutputLine({ turnOutline: { turns: [{ turn: 1, response: 'wrapped' }] } }), 'wrapped')
  assert.equal(latestOutputLine({ turnOutline: { turns: [], draft: 'drafting' } }), 'drafting')
  assert.equal(latestOutputLine({}), '')

  const text = archiveConfirmText('Agent 7', true)
  assert.match(text, /归档/)
  assert.match(text, /可恢复/)
  assert.match(text, /不是删除文件/)
  assert.match(text, /正在运行/)
  assert.match(archiveConfirmText('Agent 7', false), /不再出现在常用列表/)
})

test('foldTranscript keeps the exact logical length and truncation flag at the pruning boundary', () => {
  const entries = Array.from({ length: 21 }, (_, seq) => ({
    type: 'event', event: { type: 'user/message', seq, time: seq, data: {
      id: `u-${seq}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: `msg-${seq}` }],
    } },
  }))
  const folded = foldTranscript(entries, { limit: 10 })
  assert.deepEqual({
    total: folded.total, truncated: folded.truncated, count: folded.nodes.length, first: folded.nodes[0].text,
  }, { total: 21, truncated: true, count: 10, first: 'msg-11' })
})

test('final messages replace live chunks without corrupting the retained total', () => {
  const entries = Array.from({ length: 9 }, (_, i) => ({
    type: 'user/message', data: { content: [{ type: 'text', text: String(i) }] },
  }))
  const live = text => ({ type: 'transient', event: { type: 'assistant/live-chunk',
    data: { attemptId: 'current', chunk: { type: 'text-delta', text } } } })
  entries.push(live('a'), live('b'))
  assert.equal(foldTranscript(entries, { limit: 3 }).total, 10)
  entries.push({ type: 'assistant/message', data: { message: { content: [{ type: 'file' }] } } })
  const result = foldTranscript(entries, { limit: 3 })
  assert.equal(result.total, 10)
  assert.deepEqual(result.nodes.map(node => node.kind), ['user', 'user', 'assistant'])
  assert.equal(result.nodes[2].files, 1)
})
