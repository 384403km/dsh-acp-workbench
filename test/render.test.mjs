import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

let React
let ReactDOMClient
let dom
let harnessError = ''
try {
  const harnessHome = process.env.DSH_TEST_REACT_HOME
  const harness = createRequire(harnessHome ? resolve(harnessHome, 'package.json') : import.meta.url)
  React = harness('react')
  ReactDOMClient = harness('react-dom/client')
  const { JSDOM } = harness('jsdom')
  dom = new JSDOM('<!doctype html><html><head></head><body><div id="app"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  globalThis.HTMLElement = dom.window.HTMLElement
  globalThis.Node = dom.window.Node
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
} catch (error) {
  harnessError = error instanceof Error ? error.message : String(error)
}

function event(type, seq, data) {
  return { type: 'event', event: { type, seq, time: 1000 + seq, data } }
}

function makeSession(id, entries, running = false) {
  const listeners = new Set()
  let snapshot = {
    sessionId: id,
    pendingSubmissions: [],
    running,
    subagent: { address: { parentSessionId: 'parent-1', childSessionId: id, mode: 'continuable' } },
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,
    historyWasPartial: false,
    loadingOlder: false,
    historyLoadStatus: 'idle',
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: true,
    awaitingFirstTurn: false,
  }
  const window = { entries, hasMore: false, revision: 1, change: { kind: 'replace', entries } }
  const eventSource = {
    getSnapshot: () => window,
    subscribe: () => () => {},
  }
  return {
    sessionId: id,
    getSnapshot: () => snapshot,
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    emit: () => {
      snapshot = { ...snapshot }
      for (const listener of listeners) listener()
    },
    prompt: async () => ({ ok: true, value: { accepted: true } }),
    cancel: async () => ({ ok: true, value: { accepted: true } }),
    readAttachment: async () => ({ ok: false }),
    updateQueue: async () => ({ ok: true, value: { accepted: true } }),
    rename: async () => ({ ok: false }),
    loadOlder: async () => {},
    consumeOlder: () => false,
    loadThrough: async () => {},
    command: async () => ({ ok: false }),
    projections: { faceOf: () => ({ getSnapshot: () => undefined, subscribe: () => () => {} }) },
    eventSource,
  }
}

function makeChild(id, label, text) {
  const entries = [
    event('user/message', 1, {
      id: `u-${id}`, role: 'user', source: { kind: 'user' },
      content: [{ type: 'text', text: `task for ${label}` }],
    }),
    event('assistant/message', 2, {
      turn: 1, step: 1, stream: [],
      message: {
        id: `m-${id}`, role: 'assistant', source: { kind: 'model', provider: 'mock', model: 'mock-1' },
        content: [{ type: 'text', text }],
      },
    }),
  ]
  return { id, label, session: makeSession(id, entries) }
}

async function loadBundle(ReactValue) {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  let captured
  dom.window.__ModuleLoader__ = { load(definition) { captured = definition } }
  const run = new Function('window', 'document', 'console', 'URLSearchParams', 'Date', 'Map', 'Set', 'Promise', 'queueMicrotask', source)
  run(dom.window, dom.window.document, console, URLSearchParams, Date, Map, Set, Promise, queueMicrotask)
  assert.ok(captured, 'bundle registered')
  return captured.factory(name => {
    assert.equal(name, 'react')
    return ReactValue
  })
}

if (React === undefined) {
  test('workbench jsdom render harness', { skip: `React/jsdom harness unavailable: ${harnessError}` }, () => {})
} else {
test('workbench renders two real child panes through the degraded transcript', async () => {
  const alpha = makeChild('child-alpha', 'Alpha demo task', 'ALPHA_DONE-7f31')
  const beta = makeChild('child-beta', 'Beta demo task', 'BETA_DONE-2c94')
  const references = new Map([
    [alpha.id, { reference: { binding: { session: alpha.session, eventSource: alpha.session.eventSource }, ready: Promise.resolve(), release() {} } }],
    [beta.id, { reference: { binding: { session: beta.session, eventSource: beta.session.eventSource }, ready: Promise.resolve(), release() {} } }],
  ])
  const listSnapshot = {
    ids: ['parent-1'],
    byId: {
      'parent-1': { id: 'parent-1', displayTitle: 'Main parent', running: false, blank: false, updatedAt: 1, retainedBy: {} },
    },
    phase: 'ready',
    projectionsBySession: {
      'parent-1': {
        state: 'ready',
        values: {
          subagentCatalog: [
            { id: alpha.id, mode: 'continuable', label: alpha.label, name: 'alpha', createdAt: 10 },
            { id: beta.id, mode: 'continuable', label: beta.label, name: 'beta', createdAt: 20 },
          ],
        },
      },
      [alpha.id]: { state: 'ready', values: { subagentTiming: { settledMs: 1200, lastTurnCompleted: true } } },
      [beta.id]: { state: 'ready', values: { subagentTiming: { settledMs: 900, lastTurnCompleted: true } } },
    },
  }
  const list = {
    getSnapshot: () => listSnapshot,
    subscribe: () => () => {},
  }
  const calls = []
  const ctx = {
    slots: {
      inject() { return () => {} },
      register() { return () => {} },
      entries: () => [],
    },
    sessions: {
      list,
      retain(address, options) {
        calls.push({ kind: 'retain', address, options })
        const found = references.get(address.childSessionId)
        if (found === undefined) throw new Error(`unknown child ${address.childSessionId}`)
        return found.reference
      },
      subagentAddress(id) {
        if (id === alpha.id || id === beta.id) {
          return { parentSessionId: 'parent-1', childSessionId: id, mode: 'continuable' }
        }
        return undefined
      },
      refreshProjections() { return Promise.resolve() },
    },
    get: () => ({
      selectPanel() {},
    }),
  }
  const plugin = await loadBundle(React)
  plugin.apply(ctx)

  // Capture the actual main registration without re-running the real slot renderer.
  const registrations = []
  ctx.slots.register = (options, component) => { registrations.push({ options, component }); return () => {} }
  // Re-run only the main injection by calling the captured register path is not
  // possible after apply; instead use a fresh apply with the capturing registry.
  const registrations2 = []
  const ctx2 = {
    ...ctx,
    slots: {
      inject(key, callback) { callback(); return () => {} },
      register(options, component) { registrations2.push({ options, component }); return () => {} },
      entries: () => [],
    },
  }
  plugin.apply(ctx2)
  const main = registrations2.find(entry => entry.options.name === 'main')
  assert.ok(main, 'main registration exists')

  window.localStorage.setItem('dsh.agent-workbench.v1', JSON.stringify({
    version: 1,
    lastParentId: 'parent-1',
    byParent: {},
  }))

  const { face } = main.options.inject()
  const useSessions = selector => React.useSyncExternalStore(
    listener => face.subscribeList(listener),
    () => selector(face.listSnapshot()),
    () => selector(face.listSnapshot()),
  )
  const useSessionStatus = () => undefined
  const providerSessions = []
  const SessionProvider = ({ session, children }) => {
    providerSessions.push(session)
    return children
  }
  const factoryCalls = []
  const renderFactorySlot = (name, props, options) => {
    factoryCalls.push({ name, props, options })
    return options.fallback
  }

  const root = ReactDOMClient.createRoot(document.getElementById('app'))
  await React.act(async () => {
    root.render(React.createElement(main.component, {
      face,
      renderFactorySlot,
      SessionProvider,
      useSessionStatus,
      useSessions,
    }))
  })
  await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

  const text = document.getElementById('app').textContent
  assert.match(text, /代理工作台/)
  assert.match(text, /Alpha demo task/)
  assert.match(text, /Beta demo task/)
  assert.match(text, /ALPHA_DONE-7f31/)
  assert.match(text, /BETA_DONE-2c94/)
  assert.match(text, /Main parent/)
  assert.equal(calls.filter(call => call.kind === 'retain').length, 2)
  assert.equal(calls[0].options.source, 'agentWorkbench')
  assert.ok(providerSessions.length >= 2)
  assert.deepEqual([...new Set(providerSessions.map(reference => reference.binding.session.sessionId))].sort(), ['child-alpha', 'child-beta'])
  assert.ok(factoryCalls.length >= 2)
  assert.ok(factoryCalls.every(call => call.name === 'conversation.content'))
  assert.equal(factoryCalls[0].props.variant, 'embedded')
  assert.equal(typeof factoryCalls[0].options.slots.views, 'function')

  // Direct message through the degraded composer uses the real session.prompt
  // route shape (array content + queue/steer), not a second chat transport.
  const promptCalls = []
  alpha.session.prompt = async (content, mode) => {
    promptCalls.push({ content, mode })
    return { ok: true, value: { accepted: true } }
  }
  const textarea = document.querySelector('.dsh-wb-fallback textarea')
  const propsOf = node => {
    const key = Object.keys(node).find(candidate => candidate.startsWith('__reactProps$'))
    return key === undefined ? undefined : node[key]
  }
  await React.act(async () => {
    propsOf(textarea).onChange({ target: { value: 'ping alpha' } })
  })
  const form = textarea.closest('form')
  await React.act(async () => {
    await propsOf(form).onSubmit({ preventDefault() {} })
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(promptCalls.length, 1)
  assert.deepEqual(promptCalls[0].content, [{ type: 'text', text: 'ping alpha' }])
  assert.equal(promptCalls[0].mode, 'queue')

  // Stop is a request first; the label only says "actually ended" after the
  // session stops running.
  const cancelCalls = []
  alpha.session.cancel = async () => {
    cancelCalls.push(true)
    return { ok: true, value: { accepted: true } }
  }
  alpha.session.getSnapshot().running = true
  await React.act(async () => { alpha.session.emit() })
  const stopButton = [...document.querySelectorAll('.dsh-wb-pane button')]
    .find(button => button.title.startsWith('停止'))
  assert.ok(stopButton, 'stop button is rendered')
  assert.equal(stopButton.disabled, false)
  await React.act(async () => {
    stopButton.dispatchEvent(new dom.window.Event('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
  })
  assert.equal(cancelCalls.length, 1)
  assert.match(document.getElementById('app').textContent, /停止已请求 · 仍在运行/)
  alpha.session.getSnapshot().running = false
  await React.act(async () => { alpha.session.emit() })
  assert.match(document.getElementById('app').textContent, /已实际结束/)

  await React.act(async () => { root.unmount() })
})

test('full-page workbench filters archived children into the restorable grey list', async () => {
  const alpha = makeChild('child-alpha', 'Alpha demo task', 'ALPHA_FILTER')
  const beta = makeChild('child-beta', 'Beta demo task', 'BETA_FILTER')
  const references = new Map([
    [alpha.id, { reference: { binding: { session: alpha.session, eventSource: alpha.session.eventSource }, ready: Promise.resolve(), release() {} } }],
    [beta.id, { reference: { binding: { session: beta.session, eventSource: beta.session.eventSource }, ready: Promise.resolve(), release() {} } }],
  ])
  const listSnapshot = {
    ids: ['parent-1'],
    byId: { 'parent-1': { id: 'parent-1', displayTitle: 'Main parent', running: false, blank: false, updatedAt: 1, retainedBy: {} } },
    phase: 'ready',
    projectionsBySession: {
      'parent-1': {
        state: 'ready',
        values: {
          subagentCatalog: [
            { id: alpha.id, mode: 'continuable', label: alpha.label, createdAt: 10 },
            { id: beta.id, mode: 'continuable', label: beta.label, createdAt: 20 },
          ],
        },
      },
    },
  }
  const list = { getSnapshot: () => listSnapshot, subscribe: () => () => {} }
  const retained = []
  const ctx = {
    slots: { inject(_key, callback) { callback(); return () => {} }, register() { return () => {} }, entries: () => [] },
    sessions: {
      list,
      retain(address) {
        retained.push(address.childSessionId)
        const found = references.get(address.childSessionId)
        if (found === undefined) throw new Error(`unknown child ${address.childSessionId}`)
        return found.reference
      },
      subagentAddress(id) {
        return id === alpha.id || id === beta.id
          ? { parentSessionId: 'parent-1', childSessionId: id, mode: 'continuable' }
          : undefined
      },
      refreshProjections() { return Promise.resolve() },
    },
    get(key) {
      if (key === 'layout') return { selectPanel() {} }
      if (key === 'workspaces') return {}
      return undefined
    },
  }
  const plugin = await loadBundle(React)
  plugin.apply(ctx)
  const registrations = []
  ctx.slots.register = (options, component) => { registrations.push({ options, component }); return () => {} }
  plugin.apply(ctx)
  const main = registrations.find(entry => entry.options.name === 'main')
  assert.ok(main, 'main registration exists')

  window.localStorage.setItem('dsh.agent-workbench.archived.v1', JSON.stringify(['child-beta']))
  window.localStorage.setItem('dsh.agent-workbench.v1', JSON.stringify({
    version: 1,
    lastParentId: 'parent-1',
    byParent: {},
  }))

  const root = ReactDOMClient.createRoot(document.getElementById('app'))
  await React.act(async () => {
    root.render(React.createElement(main.component, {
      ...main.options.inject(),
      renderFactorySlot: () => null,
      SessionProvider: ({ children }) => children,
      useSessionStatus: () => undefined,
      useSessions: () => undefined,
    }))
  })
  await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

  const text = document.getElementById('app').textContent
  assert.match(text, /Alpha demo task/)
  assert.match(text, /已归档 · 1/)
  assert.match(text, /BETA_FILTER|Beta demo task/)
  assert.equal(document.querySelectorAll('.dsh-wb-archived-row').length, 1)
  assert.deepEqual(retained, ['child-alpha'])

  const restore = [...document.querySelectorAll('.dsh-wb-archived-row button')]
    .find(button => button.textContent === '恢复')
  assert.ok(restore, 'archived row offers restore')
  await React.act(async () => {
    restore.dispatchEvent(new dom.window.Event('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 30))
  })
  assert.equal(document.querySelectorAll('.dsh-wb-archived-row').length, 0)
  assert.match(document.getElementById('app').textContent, /Beta demo task/)
  assert.equal(window.localStorage.getItem('dsh.agent-workbench.archived.v1'), '[]')

  await React.act(async () => { root.unmount() })
  window.localStorage.removeItem('dsh.agent-workbench.archived.v1')
})

test('right-sidebar dock lists children and archives through the Workspace service', async () => {
  const alpha = makeChild('child-alpha', 'code-review: Alpha demo', 'ALPHA_DOCK')
  const beta = makeChild('child-beta', 'general: Beta demo', 'BETA_DOCK')
  alpha.session.getSnapshot().running = true

  let archivedIds = []
  const workspaceListeners = new Set()
  const workspacesList = {
    getSnapshot: () => ({
      items: [],
      archivedSessionIds: archivedIds,
      pinnedSessionIds: [],
      state: 'idle',
      phase: 'ready',
      error: null,
    }),
    subscribe: listener => {
      workspaceListeners.add(listener)
      return () => { workspaceListeners.delete(listener) }
    },
  }
  const archiveCalls = []
  const workspaces = {
    list: workspacesList,
    async archiveSession(sessionId, options) {
      archiveCalls.push({ kind: 'archive', sessionId, options })
      archivedIds = [...archivedIds, sessionId]
      for (const listener of workspaceListeners) listener()
    },
    async unarchiveSession(sessionId) {
      archiveCalls.push({ kind: 'unarchive', sessionId })
      archivedIds = archivedIds.filter(id => id !== sessionId)
      for (const listener of workspaceListeners) listener()
    },
  }
  const openedResources = []
  const openedTabs = []
  let selectedPanel = null
  const sidebarRight = {
    openResource(address, options) { openedResources.push({ address, options }) },
    openTab(kind) { openedTabs.push(kind) },
  }
  const sidebarRightTabs = {
    register() { return () => {} },
    get: () => ({ id: 'dsh-agent-workbench', kind: 'agent-workbench' }),
  }
  const listSnapshot = {
    ids: ['parent-1', alpha.id, beta.id],
    byId: {
      'parent-1': { id: 'parent-1', displayTitle: 'Main parent', running: false, blank: false, updatedAt: 1, retainedBy: {} },
      [alpha.id]: { id: alpha.id, running: true, origin: 'subagent', parentId: 'parent-1' },
      [beta.id]: { id: beta.id, running: false, origin: 'subagent', parentId: 'parent-1' },
    },
    phase: 'ready',
    projectionsBySession: {
      'parent-1': {
        state: 'ready',
        values: {
          subagentCatalog: [
            { id: alpha.id, mode: 'continuable', label: 'code-review: Alpha demo', createdAt: 10 },
            { id: beta.id, mode: 'continuable', label: 'general: Beta demo', createdAt: 20 },
            { id: 'external-task', mode: 'external', label: 'External one-shot task' },
          ],
        },
      },
      [alpha.id]: {
        state: 'ready',
        values: {
          modelSelection: { lastUsed: { provider: 'product-subagents:codex', model: 'gpt-5' } },
          turnOutline: [{ turn: 1, seq: 1, prompt: 'task for Alpha demo', response: 'ALPHA_LATEST_LINE' }],
          subagentTiming: { settledMs: 1200, lastTurnCompleted: true },
        },
      },
      [beta.id]: {
        state: 'ready',
        values: {
          modelSelection: { lastUsed: { provider: 'product-subagents:acp', model: 'x' } },
          turnOutline: [{ turn: 1, seq: 2, prompt: 'task for Beta demo', response: 'BETA_LATEST_LINE' }],
          subagentTiming: { settledMs: 900, lastTurnCompleted: true },
        },
      },
    },
  }
  const list = { getSnapshot: () => listSnapshot, subscribe: () => () => {} }
  const usingCalls = []
  const sessions = {
    list,
    retain() { throw new Error('the compact dock must not retain conversations to list') },
    subagentAddress(id) {
      return { parentSessionId: 'parent-1', childSessionId: id, mode: 'continuable' }
    },
    refreshProjections() { return Promise.resolve() },
    async using(target, options, operation) {
      usingCalls.push({ target, options })
      return operation({ binding: { session: makeSession(target.childSessionId, []) } })
    },
  }
  const registrations = []
  const ctx = {
    slots: {
      inject(_key, callback) { callback(); return () => {} },
      register(options, component) { registrations.push({ options, component }); return () => {} },
      entries: () => [],
    },
    sessions,
    effect(create) { create(); return () => {} },
    get(key) {
      if (key === 'sidebarRight') return sidebarRight
      if (key === 'sidebarRightTabs') return sidebarRightTabs
      if (key === 'workspaces') return workspaces
      if (key === 'layout') return { selectPanel(id) { selectedPanel = id } }
      return undefined
    },
  }
  const plugin = await loadBundle(React)
  plugin.apply(ctx)
  const dock = registrations.find(entry => entry.options.name === 'sidebar.right.pane.tab')
  assert.ok(dock, 'dock body registration exists')
  assert.equal(dock.options.key, 'dsh-agent-workbench')
  assert.equal(dock.options.inject().face.openWorkbenchTab(), true)
  assert.deepEqual(openedTabs, ['agent-workbench'])

  window.localStorage.removeItem('dsh.agent-workbench.archived.v1')
  const root = ReactDOMClient.createRoot(document.getElementById('app'))
  await React.act(async () => {
    root.render(React.createElement(dock.component, {
      ...dock.options.inject(),
      sessionId: 'parent-1',
    }))
  })
  await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

  const textOfApp = () => document.getElementById('app').textContent
  assert.match(textOfApp(), /代理工作台/)
  assert.match(textOfApp(), /code-review/)
  assert.match(textOfApp(), /general/)
  assert.match(textOfApp(), /codex/)
  assert.match(textOfApp(), /acp/)
  assert.match(textOfApp(), /ALPHA_LATEST_LINE/)
  assert.match(textOfApp(), /BETA_LATEST_LINE/)
  assert.equal(usingCalls.length, 0, 'listing never retains a child')

  const rowOf = id => document.querySelector(`.dsh-wb-dock-row[data-session-id="${id}"]`)
  const buttonIn = (node, label) => [...node.querySelectorAll('button')]
    .find(button => button.textContent === label)
  const click = async node => {
    assert.ok(node, 'target button exists')
    await React.act(async () => {
      node.dispatchEvent(new dom.window.Event('click', { bubbles: true }))
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }

  assert.ok(buttonIn(rowOf('external-task'), '打开').disabled, 'external tasks have no sidebar conversation')

  // Open goes through the existing sidebar-resource path (subagentchat).
  await click(buttonIn(rowOf(alpha.id), '打开'))
  assert.equal(openedResources.length, 1)
  assert.match(openedResources[0].address, /^dsh-resource:\/\/subagentchat\/session\/child-alpha\?parent=parent-1&mode=continuable$/)
  assert.deepEqual(openedResources[0].options, { kind: 'subagentchat' })

  // Stop reuses the two-phase request presentation and the bounded retain path.
  await click(buttonIn(rowOf(alpha.id), '停止'))
  assert.equal(usingCalls.length, 1)
  assert.deepEqual(usingCalls[0].target, { parentSessionId: 'parent-1', childSessionId: 'child-alpha', mode: 'continuable' })
  assert.equal(usingCalls[0].options.source, 'agentWorkbench')
  assert.match(textOfApp(), /停止已请求 · 仍在运行/)

  // Archiving needs a second confirmation that says it is reversible.
  await click(buttonIn(rowOf(alpha.id), '归档'))
  assert.match(textOfApp(), /归档「code-review: Alpha demo」/)
  assert.match(textOfApp(), /可恢复，不是删除文件/)
  assert.match(textOfApp(), /正在运行/)
  assert.equal(archiveCalls.length, 0, 'one click never archives')
  await click(buttonIn(rowOf(alpha.id), '确认归档'))
  assert.equal(archiveCalls.length, 1)
  assert.deepEqual(archiveCalls[0], {
    kind: 'archive',
    sessionId: 'child-alpha',
    options: { stopActivity: true },
  })
  assert.equal(rowOf(alpha.id).getAttribute('data-archived'), 'true')
  assert.match(textOfApp(), /已归档/)
  assert.ok(buttonIn(rowOf(alpha.id), '恢复'), 'archived row offers restore')

  // An idle child archives without asking the host to stop activity.
  await click(buttonIn(rowOf(beta.id), '归档'))
  await click(buttonIn(rowOf(beta.id), '确认归档'))
  assert.equal(archiveCalls.length, 2)
  assert.deepEqual(archiveCalls[1].options, { stopActivity: false })

  // Restore calls unarchive and returns the row to the active list.
  await click(buttonIn(rowOf(alpha.id), '恢复'))
  assert.equal(archiveCalls.length, 3)
  assert.deepEqual(archiveCalls[2], { kind: 'unarchive', sessionId: 'child-alpha' })
  assert.equal(rowOf(alpha.id).getAttribute('data-archived'), 'false')

  // The full-page panel remains a secondary entry.
  await click(buttonIn(document.querySelector('.dsh-wb-dock-head'), '整页'))
  assert.equal(selectedPanel, 'dsh-agent-workbench')

  await React.act(async () => { root.unmount() })
})
}

