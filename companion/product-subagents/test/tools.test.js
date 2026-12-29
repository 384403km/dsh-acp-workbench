import nodeTest from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, getEventListeners } from 'node:events'
import Module from 'node:module'
import { resolve } from '../fixtures/dsh-tools.js'
import * as progress from '../lib/progress.js'

// Exercise the host's real argument/schema conversion whenever it is installed.
// Only the absent peer itself is optional; a broken installation must fail.
let installed = false
try {
  await import('@deepseek-ai/dsh-tools')
  installed = true
} catch (error) {
  if (error.code !== 'ERR_MODULE_NOT_FOUND' || !error.message.includes("package '@deepseek-ai/dsh-tools'")) throw error
}
const hooks = installed ? undefined : Module.registerHooks?.({ resolve })
if (!installed && !hooks && Module.register) Module.register('../fixtures/dsh-tools.js', import.meta.url)
const available = installed || hooks || Module.register
const test = available ? nodeTest : nodeTest.skip // loader hooks require Node 18.19+ or 20.6+.
console.log('Tool tests:', installed ? 'DSH defineTool' : available ? 'local identity fixture' : 'skipped (no loader)')
const { registerProductWait } = available ? await import('../lib/tools/product-wait.js') : {}
const { registerSubagentProgress } = available ? await import('../lib/tools/subagent-progress.js') : {}
const { registerProductDelegate } = available ? await import('../lib/tools/product-delegate.js') : {}
hooks?.deregister()

const answer = '结果'.repeat(300)
const events = [
  { type: 'turn/start', time: 1, data: { turn: 1 } },
  { type: 'assistant/message', time: 2, data: { message: { content: [{ type: 'text', text: answer }] } } },
  { type: 'turn/end', time: 3, data: { turn: 1, reason: { kind: 'completed' } } },
]

function fixture({ activity = 'inactive', live, duringList, listed = true, observe } = {}) {
  const emitter = new EventEmitter()
  const controller = new AbortController()
  const calls = { observed: 0, disposed: 0 }
  const registered = {}
  const services = {
    sessions: { get: () => live },
    sessionQuery: { observeSession: async (_, options) => {
      calls.observed++
      const cut = await observe?.(options, controller)
      return { events, ...cut, [Symbol.dispose]() { calls.disposed++ } }
    } },
  }
  const ctx = {
    on(name, handler) {
      emitter.on(name, handler)
      return () => emitter.off(name, handler)
    },
    get: name => services[name],
    subagents: {
      async listDescendants() {
        duringList?.(emitter, controller)
        return listed ? [{ id: 'child', depth: 1, activity }] : []
      },
    },
    tools: { register(tool) { registered[tool.name] = tool } },
  }
  const deps = { ...progress, bindings: new Map(), registry: new Map() }
  registerProductWait(ctx, deps)
  registerSubagentProgress(ctx, deps)
  const execute = name => registered[name].execute({ subagent_id: 'child', timeout_ms: 1000 }, {
    agent: { session: { id: 'parent' } }, signal: controller.signal,
  })
  return { execute, emitter, controller, calls, deps }
}

test('ready child: wait returns the full answer, progress a preview; both release cold observations', async () => {
  const { execute, calls } = fixture()
  const ready = await execute('product_wait')
  assert.equal(ready.status, 'ready')
  assert.equal(ready.answer, answer)
  assert.equal(ready.stopReason, 'completed')
  const status = await execute('subagent_progress')
  assert.equal(status.lastAnswer, answer.slice(0, 300))
  assert.deepEqual(calls, { observed: 2, disposed: 2 })
})

test('live child: use its own snapshot instead of opening a cold observation', async () => {
  const { execute, calls } = fixture({ live: { snapshotEvents: () => events } })
  assert.equal((await execute('subagent_progress')).lastAnswer, answer.slice(0, 300))
  assert.equal((await execute('product_wait')).answer, answer)
  assert.equal(calls.observed, 0)
})

test('a child settling while listDescendants resolves is not missed', async () => {
  const { execute, emitter, controller } = fixture({
    activity: 'running',
    duringList: bus => bus.emit('subagent/end', { id: 'child', parentSessionId: 'parent',
      lastAssistantMessage: [{ type: 'text', text: 'fresh' }], stopReason: 'completed' }),
  })
  const out = await execute('product_wait')
  assert.equal(out.status, 'completed')
  assert.equal(out.answer, 'fresh')
  assert.equal(emitter.listenerCount('subagent/end'), 0)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('ordinary completion cleans up caller abort listeners and ignores unrelated children', async () => {
  const { execute, emitter, controller } = fixture({ activity: 'running' })
  const pending = execute('product_wait')
  await new Promise(resolve => setImmediate(resolve))
  emitter.emit('subagent/end', { id: 'other', stopReason: 'error' })
  emitter.emit('subagent/end', { id: 'child', stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: 'ok' }] })
  assert.equal((await pending).answer, 'ok')
  assert.equal(emitter.listenerCount('subagent/end'), 0)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('unknown children do not expose another session snapshot', async () => {
  const { execute, calls } = fixture({ listed: false, live: { events } })
  assert.equal((await execute('product_wait')).status, 'unknown')
  const out = await execute('subagent_progress')
  assert.equal(out.status, 'unknown')
  assert.equal(out.lastAnswer, undefined)
  assert.equal(calls.observed, 0)
})

test('aborting the wait releases the subscription without reading another snapshot', async () => {
  const { execute, emitter, controller, calls } = fixture({ activity: 'running' })
  const pending = execute('product_wait')
  controller.abort()
  assert.equal((await pending).status, 'aborted')
  assert.equal(emitter.listenerCount('subagent/end'), 0)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
  assert.equal(calls.observed, 0)
})

test('a matching event cannot bypass direct-child verification', async () => {
  const { execute } = fixture({ listed: false,
    duringList: bus => bus.emit('subagent/end', { id: 'child', lastAssistantMessage: [{ type: 'text', text: 'hidden' }] }),
  })
  assert.deepEqual(await execute('product_wait'), { childId: 'child', status: 'unknown' })
})

test('direct-mode children can report a durable binding without a product_submit marker', async () => {
  const { execute, deps } = fixture()
  deps.registry.set('child', { product: 'codex', remoteId: 'thread-456' })
  for (const tool of ['product_wait', 'subagent_progress']) {
    const value = await execute(tool)
    assert.equal(value.pinnedProduct, 'codex')
    assert.equal(value.remoteSessionId, 'thread-456')
  }
})

test('cold snapshots exclude inherited parent answers and counters', async () => {
  const { execute, calls } = fixture({ observe: () => ({ inheritedEventCount: events.length }) })
  const waiting = await execute('product_wait')
  assert.equal(waiting.answer, undefined)
  assert.deepEqual(waiting.trace, [])
  assert.equal((await execute('subagent_progress')).lastAnswer, undefined)
  assert.deepEqual(calls, { observed: 2, disposed: 2 })
})

test('caller cancellation also covers a pending cold read and disposes a late observation', async () => {
  let release
  const { execute, calls, emitter } = fixture({
    observe: (_, controller) => new Promise(resolve => { release = resolve; controller.abort() }),
  })
  const out = await execute('product_wait')
  assert.equal(out.status, 'aborted')
  assert.equal(emitter.listenerCount('subagent/end'), 0)
  release()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.disposed, 1)
})

test('the same timeout covers the cold snapshot and cancels host work', async () => {
  let hostSignal
  const { execute, controller } = fixture({
    observe: ({ signal }) => new Promise(() => { hostSignal = signal }),
  })
  assert.equal((await execute('product_wait')).status, 'timeout')
  assert.equal(hostSignal.aborted, true)
  assert.equal(controller.signal.aborted, false)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('delegation checks both live and restored role limits before launching a product', async () => {
  const roles = new Map([['general',{ id:'general', permissionMode:'full', provider:'demo' }],
    ['explore',{ id:'explore', permissionMode:'readonly', provider:'demo' }]])
  const bindings = new Map(), registry = new Map()
  let delegate, launched = 0
  registerProductDelegate({ tools: { register(tool) { delegate = tool } } }, {
    roles: { list: () => [...roles.values()], get: id => roles.get(id) },
    bindings, registry, availableProviders: ['demo'], availability: { demo: { registered: true } },
    bridges: { demo: {
      async create() { launched++; return {} },
      async submit() { return { text:'ok', stopReason:'end_turn' } },
      async dispose() {},
    } },
  })
  const call = role => delegate.execute({ role, task:'read', background:false },
    { agent: { session: { id:'caller', header: { cwd:process.cwd() } } } })
  // The real DSH schema can reject the enum before the tool body runs.
  await assert.rejects(call('typo'), /unknown role|invalid arguments: "role" must be one of/)
  for (const records of [bindings,registry]) {
    records.set('caller', { allowDelegation:false, settings:{ permissionMode:'readonly' } })
    await assert.rejects(call('explore'), /may not delegate/)
    records.set('caller', { allowDelegation:true, settings:{ permissionMode:'readonly' } })
    await assert.rejects(call('general'), /permission escalation blocked/)
    records.clear()
  }
  assert.equal(launched, 0)
  assert.equal((await call('explore')).output, 'ok')
  assert.equal(launched, 1)
})
