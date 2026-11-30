import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

async function loadPlugin() {
  const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  let captured
  const document = {
    visibilityState: 'visible',
    getElementById: () => null,
    createElement: tag => ({ tag, id: '', textContent: '' }),
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  }
  class Component {
    constructor(props) { this.props = props; this.state = {} }
    setState(patch) { this.state = { ...this.state, ...patch } }
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {},
    useMemo: factory => factory(),
    useCallback: callback => callback,
    useRef: value => ({ current: value }),
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
    Component,
  }
  const sandbox = {
    window: { __ModuleLoader__: { load(definition) { captured = definition } }, localStorage: undefined },
    document,
    console,
    URLSearchParams,
    Date,
    Map,
    Set,
    Promise,
    JSON,
    Object,
    Array,
    Math,
    String,
    Number,
    Boolean,
    Symbol,
    Error,
    setTimeout,
    clearTimeout,
    queueMicrotask,
  }
  vm.runInNewContext(source, sandbox, { filename: 'lib/client.js' })
  assert.ok(captured, 'bundle registered a module')
  assert.equal(captured.id, 'dsh-plugin-agent-workbench')
  return captured.factory(name => {
    assert.equal(name, 'react')
    return React
  })
}

test('client bundle registers the plugin without touching ctx.tools', async () => {
  const plugin = await loadPlugin()
  assert.deepEqual([...plugin.inject], ['sessions', 'slots', 'sidebarRight', 'sidebarRightTabs', 'workspaces'])
  assert.equal(typeof plugin.apply, 'function')

  const injections = new Map()
  const registrations = []
  const tabDefinitions = []
  const list = {
    getSnapshot: () => ({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} }),
    subscribe: () => () => {},
  }
  const sidebarRightTabs = {
    register(definition) { tabDefinitions.push(definition); return () => {} },
    get: kind => tabDefinitions.find(definition => definition.kind === kind),
  }
  const base = {
    slots: {
      inject(key, callback) { injections.set(key, callback); return () => {} },
      register(options, component) { registrations.push({ options, component }); return () => {} },
      registerFactory() { return () => {} },
      entries: () => [],
    },
    sessions: {
      list,
      retain() { throw new Error('retain must not run during activation') },
      subagentAddress() { return undefined },
      refreshProjections() { return Promise.resolve() },
    },
    effect(create) { const dispose = create(); return typeof dispose === 'function' ? dispose : () => {} },
    get: key => (key === 'sidebarRightTabs' ? sidebarRightTabs : undefined),
  }
  const ctx = new Proxy(base, {
    get(target, key, receiver) {
      if (key === 'tools') throw new Error('the workbench must never touch ctx.tools')
      return Reflect.get(target, key, receiver)
    },
  })
  plugin.apply(ctx)

  assert.deepEqual([...injections.keys()], [
    'sidebar.right.pane.tab', 'sidebar.footer.action', 'main', 'conversation.session.header.actions',
  ])
  for (const callback of injections.values()) callback()

  assert.equal(tabDefinitions.length, 1)
  const tab = tabDefinitions[0]
  assert.equal(tab.id, 'dsh-agent-workbench')
  assert.equal(tab.kind, 'agent-workbench')
  assert.equal(tab.priority, 'extension')
  assert.equal(tab.keepMounted, true)
  assert.equal(tab.title(), '代理工作台')
  assert.equal(tab.guide.length, 1)
  assert.equal(tab.guide[0].id, 'agent-workbench')
  assert.equal(tab.guide[0].order, 60)
  assert.equal(tab.guide[0].title(), '代理工作台')
  assert.equal(tab.guide[0].description(), '管理当前主会话的子会话')

  const keys = registrations.map(entry => entry.options.name)
  assert.deepEqual(keys, [
    'sidebar.right.pane.tab', 'sidebar.footer.action', 'main', 'conversation.session.header.actions',
  ])
  const dock = registrations.find(entry => entry.options.name === 'sidebar.right.pane.tab')
  assert.equal(dock.options.key, 'dsh-agent-workbench')
  assert.equal(typeof dock.options.inject, 'function')
  const main = registrations.find(entry => entry.options.name === 'main')
  assert.equal(main.options.key, 'dsh-agent-workbench')
  assert.ok(main.options.children['dsh-workbench.session'])
  assert.equal(main.options.children['dsh-workbench.session'].scope, 'session')
  const header = registrations.find(entry => entry.options.name === 'conversation.session.header.actions')
  assert.equal(header.options.id, 'subagent-catalog')
  assert.equal(header.options.priority, -2)
  const sidebar = registrations.find(entry => entry.options.name === 'sidebar.footer.action')
  assert.equal(sidebar.options.id, 'dsh-agent-workbench')
  assert.equal(typeof sidebar.options.inject().face.openWorkbenchTab, 'function')
})

test('host half is inert and importable', async () => {
  const source = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.match(source, /export const inject = \[\]/)
  assert.match(source, /export function apply\(\) \{\}/)
  assert.doesNotMatch(source, /ctx\.tools|product_delegate|registerProvider/)
  const host = await import('../lib/index.js')
  assert.deepEqual([...host.inject], [])
  assert.equal(typeof host.apply, 'function')
  assert.equal(host.apply(), undefined)
})
