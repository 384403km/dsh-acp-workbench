import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { compose } from '../scripts/build.mjs'

const home = process.env.DSH_TEST_REACT_HOME
const require = createRequire(home ? resolve(home, 'package.json') : import.meta.url)
const { JSDOM } = require('jsdom')
const dom = new JSDOM('<!doctype html><html><head></head><body><div id="app"></div></body></html>', {
  url: 'http://127.0.0.1/', pretendToBeVisual: true,
})
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Node = dom.window.Node
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const React = require('react')
const { createRoot } = require('react-dom/client')
const { act, createElement: h } = React
let definition
window.__ModuleLoader__ = { load(value) { definition = value } }
new Function('window', 'document', await compose())(window, document)
const get = selector => document.querySelector(selector)
const getAll = selector => [...document.querySelectorAll(selector)]
const button = (row, label) => [...row.querySelectorAll('button')].find(node => node.textContent === label)
const click = async node => { assert.ok(node); await act(async () => node.click()) }
const pane = id => get(`.dsh-wb-pane[aria-label="${id} 子会话"]`)
const row = id => get(`.dsh-wb-dock-row[data-session-id="${id}"]`)
const stop = id => pane(id).querySelector('button[title^="停止"]')
const draft = id => pane(id).querySelector('textarea')
async function typeDraft(id, text) {
  const input = draft(id)
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(input, text)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.equal(input.value, text)
}

async function mount(t, { view = 'main', running = false, workspaces, renderFactorySlot, refresh, entries = [], noSource = false, retainReady } = {}) {
  window.localStorage.clear()
  window.localStorage.setItem('dsh.agent-workbench.v1', JSON.stringify({ version: 1, lastParentId: 'p', byParent: {} }))
  const sessions = {}
  const listeners = new Set()
  const releases = []
  const registrations = {}
  const catalog = ['a', 'b'].map((id, index) => {
    const changes = new Set()
    let snapshot = { sessionId: id, running: running && index === 0 }
    const window = { entries, revision: 0, hasMore: false }
    const eventSource = noSource ? undefined : { getSnapshot: () => window, subscribe: () => () => {} }
    sessions[id] = {
      sessionId: id,
      eventSource,
      getSnapshot: () => snapshot,
      subscribe: fn => { changes.add(fn); return () => changes.delete(fn) },
      setRunning(value) {
        snapshot = { ...snapshot, running: value }
        for (const fn of changes) fn()
      },
      cancel: async () => ({ ok: true, value: { accepted: true } }),
    }
    return { id, mode: 'continuable', label: id, createdAt: index }
  })
  let state = {
    ids: ['p', 'a', 'b'], phase: 'ready',
    byId: {
      p: { id: 'p', title: 'parent' }, a: { id: 'a', parentId: 'p', origin: 'subagent', running },
      b: { id: 'b', parentId: 'p', origin: 'subagent', running: false },
    },
    projectionsBySession: { p: { state: 'ready', values: { subagentCatalog: catalog } } },
  }
  const publish = patch => {
    state = { ...state, ...patch }
    for (const fn of listeners) fn()
  }
  const ctx = {
    slots: {
      inject(_key, cb) { cb(); return () => {} },
      register(options, component) { registrations[options.name] = { options, component }; return () => {} },
      entries: () => [],
    },
    workspaces,
    sessions: {
      list: {
        getSnapshot: () => state,
        subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) },
      },
      retain(address) {
        const id = address.childSessionId
        const session = sessions[id]
        assert.ok(session)
        return { binding: { session, eventSource: session.eventSource }, ready: retainReady?.(id) ?? Promise.resolve(), release: () => releases.push(id) }
      },
      subagentAddress: id => sessions[id] && { parentSessionId: 'p', childSessionId: id, mode: 'continuable' },
      async refreshProjections(id) { if (refresh) await refresh(id, publish, state) },
    },
    get: () => undefined,
  }
  definition.factory(require).apply(ctx)
  const slot = (key, props) => {
    const { options, component } = registrations[key]
    return h(component, { ...options.inject(), ...props, key })
  }
  const caught = []
  const root = createRoot(document.getElementById('app'), {
    onCaughtError: error => { caught.push(error) },
  })
  t.after(async () => { await act(async () => root.unmount()) })
  await act(async () => root.render(h(React.Fragment, null,
    view !== 'dock' && slot('main', {
      SessionProvider: ({ children }) => children, useSessions: () => undefined, useSessionStatus: () => undefined,
      renderFactorySlot: renderFactorySlot ?? ((_name, _props, options) => options.fallback),
    }),
    view !== 'main' && slot('sidebar.right.pane.tab', { sessionId: 'p' }))))
  return {
    sessions, releases, publish, caught,
    async running(value) {
      await act(async () => {
        sessions.a.setRunning(value)
        publish({ byId: { ...state.byId, a: { ...state.byId.a, running: value } } })
      })
    },
  }
}

test('closing pane A does not discard the unsent draft in retained pane B', async t => {
  const { releases, publish } = await mount(t)
  await typeDraft('b', 'draft in b')
  await act(async () => publish({}))
  assert.equal(draft('b').value, 'draft in b', 'input survived an ordinary parent refresh')
  await click(pane('a').querySelector('button[title^="从工作台移除"]'))
  assert.deepEqual(releases, ['a'])
  assert.equal(draft('b').value, 'draft in b')
})

test('focus mode and split mode do not discard a retained child draft', async t => {
  await mount(t)
  await typeDraft('b', 'persistent draft')
  await click(button(get('.dsh-wb-tabs'), 'a'))
  assert.equal(draft('b').value, 'persistent draft', 'switching selection alone retained the draft')
  await click(button(document, '单栏'))
  assert.equal(pane('a').hidden, false)
  assert.equal(pane('b').hidden, true)
  await click(button(get('.dsh-wb-tabs'), 'b'))
  assert.equal(pane('a').hidden, true)
  assert.equal(pane('b').hidden, false)
  await click(button(document, '双栏'))
  assert.equal(pane('a').hidden, false)
  assert.equal(draft('b').value, 'persistent draft')
})

test('a stop response from the previous turn cannot disable stopping the next turn', async t => {
  const app = await mount(t, { running: true })
  let finish
  app.sessions.a.cancel = () => new Promise(resolve => { finish = resolve })
  await click(stop('a'))
  assert.match(pane('a').textContent, /正在请求停止/)
  await app.running(false)
  await app.running(true)
  await act(async () => finish({ ok: true, value: { accepted: true } }))
  assert.equal(stop('a').disabled, false)
  assert.doesNotMatch(pane('a').textContent, /停止已请求/)
})

test('the dock ignores a stop response delivered after the next turn has started', async t => {
  const app = await mount(t, { view: 'dock', running: true })
  let finish
  app.sessions.a.cancel = () => new Promise(resolve => { finish = resolve })
  await click(button(row('a'), '停止'))
  assert.match(row('a').textContent, /正在请求停止/)
  await app.running(false)
  await app.running(true)
  await act(async () => finish({ ok: true, value: { accepted: true } }))
  assert.equal(button(row('a'), '停止')?.disabled, false)
  assert.doesNotMatch(row('a').textContent, /停止已请求/)
})

test('dock discards old stop errors when the child starts a new turn', async t => {
  const app = await mount(t, { running: true, view: 'dock' })
  app.sessions.a.cancel = async () => ({ ok: false, error: { message: 'failure of turn 1' } })
  await click(button(row('a'), '停止'))
  assert.match(row('a').textContent, /停止失败/)
  await app.running(false)
  await app.running(true)
  assert.doesNotMatch(row('a').textContent, /停止失败/)
  assert.match(row('a').textContent, /运行中/)
})

test('local-only archiving updates both mounted views and releases the hidden conversation', async t => {
  const { releases } = await mount(t, { view: 'both' })
  await click(button(row('a'), '归档'))
  await click(button(row('a'), '确认归档'))
  assert.equal(row('a').dataset.archived, 'true')
  assert.deepEqual({ archived: getAll('.dsh-wb-archived-row').length, releases: [...releases] }, { archived: 1, releases: ['a'] })
  await click(button(row('a'), '恢复'))
  assert.equal(getAll('.dsh-wb-archived-row').length, 0)
})

test('a read-only workspace snapshot does not nullify successful local-only archive', async t => {
  const workspaces = { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: [] }), subscribe: () => () => {} } }
  await mount(t, { view: 'dock', workspaces })
  await click(button(row('a'), '归档'))
  await click(button(row('a'), '确认归档'))
  assert.match(get('.dsh-wb-dock').textContent, /仅在本机工作台隐藏/)
  assert.equal(row('a').dataset.archived, 'true')
  await click(button(row('a'), '恢复'))
  assert.equal(row('a').dataset.archived, 'false')
})

test('publishing only unchanged catalog membership must not trigger a refresh feedback loop', async t => {
  const refreshed = []
  await mount(t, {
    view: 'dock',
    refresh(id, publish, state) {
      refreshed.push(id)
      if (id === 'a' && refreshed.length < 12) {
        // Cap the intentionally reproduced feedback loop in this synthetic host.
        publish({ projectionsBySession: { ...state.projectionsBySession,
          a: { state: 'error', values: {}, error: 'projection unavailable' },
        } })
      }
    },
  })
  assert.deepEqual(refreshed, ['p', 'a', 'b'])
})

test('a native factory throwing immediately falls back to the existing composer', async t => {
  const warn = t.mock.method(console, 'warn', () => {})
  const app = await mount(t, { renderFactorySlot() { throw new Error('synthetic unavailable native renderer') } })
  assert.ok(draft('a'))
  assert.ok(app.caught.some(error => error.message.includes('synthetic unavailable')))
  assert.match(warn.mock.calls[0].arguments[0], /using degraded pane/)
})

test('a file-only prompt has a visible attachment indicator in the degraded transcript', async t => {
  const entries = [{ type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: {
    id: 'u', role: 'user', source: { kind: 'user' }, content: [{ type: 'file', attachment: { name: 'demo.txt' } }],
  } } }]
  await mount(t, { entries })
  const line = pane('a').querySelector('[data-kind="user"]')
  assert.ok(line)
  assert.match(line.textContent, /文件|demo\.txt/)
})

test('a host with no event window still renders an operable fallback', async t => {
  await mount(t, { noSource: true })
  assert.ok(draft('a'))
  assert.match(pane('a').textContent, /尚无消息/)
})

test('an explicit refusal to cancel does not get reported as accepted', async t => {
  const app = await mount(t, { running: true })
  app.sessions.a.cancel = async () => ({ ok: true, value: { accepted: false } })
  await click(stop('a'))
  assert.match(pane('a').textContent, /停止失败/)
  assert.equal(stop('a').disabled, false)
})

test('a host archive refusal is shown without hiding the child', async t => {
  const workspaces = { archiveSession: async () => ({ ok: false, error: 'workspace unavailable' }) }
  await mount(t, { view: 'dock', workspaces })
  await click(button(row('a'), '归档'))
  await click(button(row('a'), '确认归档'))
  assert.equal(row('a').dataset.archived, 'false')
  assert.match(get('.dsh-wb-dock').textContent, /workspace unavailable/)
})

test('a host archive cannot be locally restored when the host is read-only', async t => {
  const workspaces = { list: { getSnapshot: () => ({ phase: 'ready', archivedSessionIds: ['a'] }), subscribe: () => () => {} } }
  await mount(t, { view: 'dock', workspaces })
  await click(button(row('a'), '恢复'))
  assert.equal(row('a').dataset.archived, 'true')
  assert.match(get('.dsh-wb-dock-toast').textContent, /没有.*恢复|无法恢复/)
})

test('a refused submission keeps the visible draft and restores the send button', async t => {
  const app = await mount(t)
  app.sessions.b.prompt = async () => ({ ok: true, value: { accepted: false } })
  await typeDraft('b', 'important correction')
  await click(button(pane('b'), '发送'))
  assert.equal(draft('b').value, 'important correction')
  assert.match(pane('b').textContent, /草稿已保留/)
  assert.equal(button(pane('b'), '发送').disabled, false)
})

test('a rejected retain is released once; retry only binds the failed child', async t => {
  const attempts = []
  const { releases } = await mount(t, { retainReady(id) {
    attempts.push(id)
    if (attempts.length === 1) return Promise.reject(new Error('unavailable'))
  } })
  assert.deepEqual(releases, ['a'])
  assert.equal(getAll('.dsh-wb-spinner').length, 0)
  await typeDraft('b', 'still here')
  await click(button(document, '重试'))
  assert.ok(draft('a'))
  assert.equal(draft('b').value, 'still here')
  assert.deepEqual(attempts, ['a','b','a'])
  assert.deepEqual(releases, ['a'])
})
