// Browser-only host. State is scoped to this page; reload keeps just the plugin's localStorage.
import * as React from 'react'
import { createRoot } from 'react-dom/client'

const h = React.createElement
const options = { view: 'main', ...Object.fromEntries(new URLSearchParams(location.search)) }
const parentId = 'parent-01'
const catalog = [
  ['alpha-6abf123456', 'review: 检查工作台侧栏的归档状态与恢复行为', 'continuable', 'codex'],
  ['beta-d6a2dd03ff', 'docs: 中文说明与命令校验', 'continuable', 'acp'],
  ['readonly-02', 'snapshot: 单次报告', 'one-shot', 'local'],
  ['external-77', 'external: 外部任务', 'external', 'external'],
].map(([id, label, mode, provider], i) => ({ id, label, mode, provider, createdAt: Date.now() - 60000 * (5 - i) }))

const calls = []
const trace = (kind, data) => calls.push({ kind, ...data })
const pending = new Map()
const success = { ok: true, value: { accepted: true } }
async function reply(kind, id) {
  switch (options[kind]) {
    case 'delay': return new Promise(resolve => pending.set(kind + id, resolve))
    case 'refuse': return { ok: true, value: { accepted: false } }
    case 'error': return { ok: false, error: { message: '示例：请求未被宿主接受。' } }
    case 'reject': throw new Error('示例：宿主暂时离线。')
    default: return success
  }
}

function store(value) {
  const listeners = new Set()
  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    getSnapshot: () => value,
    update(patch) {
      value = { ...value, ...patch }
      for (const fn of listeners) fn()
    },
  }
}

const sessions = {}
const byId = {
  [parentId]: { id: parentId, displayTitle: '工作台测试 · 版本核对' },
  other: { id: 'other', displayTitle: '无子会话的示例' },
}
const projections = { [parentId]: { state: 'ready', values: { subagentCatalog: catalog } } }
function append(id, role, text) {
  const events = sessions[id].eventSource
  if (!events) return
  const { revision, entries } = events.getSnapshot()
  const seq = revision + 1
  const source = role === 'user' ? { kind: 'user' } : { kind: 'model', model: 'qa' }
  const content = text == null ? [{ type: 'file', attachment: { name: 'demo.txt' } }] : [{ type: 'text', text }]
  const message = { role, id: 'm-' + id + seq, source, content }
  const data = role === 'user' ? message : { turn: Math.ceil(seq / 2), step: 1, stream: [], message }
  const event = { type: role + '/message', time: Date.now(), seq, data }
  events.update({ revision: seq, entries: [...entries, { type: 'event', event }] })
}

for (const { id, label, mode, provider } of catalog) {
  const running = id.startsWith('alpha')
  const latest = running ? '已核对条目，正在等待工作区返回。' : '已完成初步校验。'
  projections[id] = {
    state: 'ready',
    values: {
      modelSelection: { lastUsed: { provider: 'product-subagents:' + provider, model: 'qa' } },
      subagentTiming: { settledMs: 17000, lastTurnCompleted: true },
      turnOutline: [{ turn: 1, seq: 1, prompt: label, response: latest }],
    },
  }
  if (mode === 'external') continue
  byId[id] = { id, running, parentId, origin: 'subagent' }
  sessions[id] = {
    ...store({ sessionId: id, running }),
    sessionId: id,
    eventSource: options.noSource ? undefined : store({ entries: [], hasMore: false, revision: 0 }),
    async prompt(content, mode) {
      trace('prompt', { id, content, mode })
      const result = await reply('prompt', id)
      if (result.ok && result.value.accepted) append(id, 'user', content[0].text)
      return result
    },
    cancel() {
      trace('cancel', { id })
      return reply('cancel', id)
    },
  }
  append(id, 'user', '任务：' + label + '。')
  append(id, 'assistant', latest)
  if (id.startsWith('beta')) append(id, 'user', null)
  if (options.history) {
    for (let i = 1; i <= 32; i++) append(id, i % 2 ? 'user' : 'assistant', '示例对话：第 ' + i + ' 行 · 多轮会话滚动测试。')
  }
}

const list = store({ ids: Object.keys(byId), byId, projectionsBySession: projections, phase: 'ready' })
const snapshots = () => new Map(Object.entries(sessions).map(([id, session]) => [id, session.getSnapshot()]))
const status = store({ sessions: snapshots() })
for (const session of Object.values(sessions)) session.subscribe(() => status.update({ sessions: snapshots() }))

function running(id, value) {
  sessions[id].update({ running: value })
  const { byId } = list.getSnapshot()
  list.update({ byId: { ...byId, [id]: { ...byId[id], running: value } } })
}

function approval(id, answerable = true) {
  sessions[id].update({
    pendingInteraction: {
      kind: 'approval', toolName: 'write_demo', reason: '离线审批样例', answerable,
      async answer(outcome) {
        trace('answer', { id, outcome })
        sessions[id].update({ pendingInteraction: null })
        return success
      },
    },
  })
}

const workspaceList = store({ phase: 'ready', archivedSessionIds: [] })
const workspaces = {
  list: workspaceList,
  async archiveSession(id, options) {
    trace('archive', { id, options })
    const result = await reply('archive', id)
    if (!result.ok) return result
    if (options.stopActivity) running(id, false)
    workspaceList.update({ archivedSessionIds: [...workspaceList.getSnapshot().archivedSessionIds, id] })
  },
  async unarchiveSession(id) {
    trace('unarchive', { id })
    workspaceList.update({ archivedSessionIds: workspaceList.getSnapshot().archivedSessionIds.filter(other => other !== id) })
  },
}

const registrations = {}
const tabs = new Map()
const services = {
  workspaces,
  layout: { selectPanel(id) { trace('panel', { id }) } },
  sidebarRightTabs: {
    register(item) { tabs.set(item.kind, item); return () => tabs.delete(item.kind) },
    get: kind => tabs.get(kind),
  },
  sidebarRight: {
    openResource(url, options) { trace('resource', { url, options }) },
    openTab(id) { trace('tab', { id }) },
  },
  uiWorkspace: { async openSession(address) { trace('open', { address }) } },
}
if (options.archive === 'local') delete services.workspaces
if (options.archive === 'readonly') services.workspaces = { list: workspaceList }

const ctx = {
  slots: {
    inject(key, register) { register() },
    register(options, component) { registrations[options.name] = { options, component } },
  },
  sessions: {
    list,
    subagentAddress(id) {
      if (sessions[id]) return { childSessionId: id, parentSessionId: parentId, mode: catalog.find(row => row.id === id).mode }
    },
    retain({ childSessionId: id }, options) {
      trace('retain', { id, options })
      const session = sessions[id]
      if (!session) throw new Error('Unavailable child: ' + id)
      return {
        binding: { session, eventSource: session.eventSource },
        ready: Promise.resolve(success),
        release() { trace('release', { id }) },
      }
    },
    async using({ childSessionId: id }, options, fn) {
      trace('using', { id, options })
      return fn({ binding: { session: sessions[id] } })
    },
    async refreshProjections(id) { trace('refresh', { id }) },
  },
  get: key => services[key],
}
if (options.retainOnly) delete ctx.sessions.using

// Exercise native slot composition separately from the workbench's own fallback chat.
const SessionContext = React.createContext(null)
function SessionProvider({ session, children }) {
  return h(SessionContext.Provider, { value: session.binding.session }, children)
}

function NativeTestView() {
  const session = React.useContext(SessionContext)
  const [value, setValue] = React.useState('')
  return h('div', { 'data-native': session.sessionId }, '原生插槽测试 · ' + session.sessionId,
    h('textarea', { value, onChange: event => setValue(event.target.value) }))
}

function renderFactorySlot(name, props, { slots, fallback }) {
  if (name !== 'conversation.content' || props.variant !== 'embedded') throw new Error('Incorrect native slot props')
  switch (options.factory) {
    case 'throw': throw new Error('QA_NATIVE_UNAVAILABLE')
    case 'native': return h(slots.views, {
      renderSlot(name, props) {
        if (name !== 'conversation.session' || props.view !== 'chat') throw new Error('Incorrect view props')
        return h(NativeTestView)
      },
    })
    case 'null': return null
    default: return fallback
  }
}

window.definition.factory(dep => {
  if (dep !== 'react') throw new Error('Unknown dependency: ' + dep)
  return React
}).apply(ctx)

function slot(name, props) {
  const { options, component } = registrations[name]
  return h(component, { ...options.inject(), ...props })
}

const key = 'dsh.agent-workbench.v1'
if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, lastParentId: parentId, byParent: {} }))
const app = document.getElementById('app')
const root = createRoot(app, {
  onCaughtError(error) {
    if (options.factory === 'throw' && error.message === 'QA_NATIVE_UNAVAILABLE') trace('caught')
    else console.error(error)
  },
})
app.style.gridTemplateColumns = options.view === 'both' ? 'minmax(0, 1fr) 346px' : 'minmax(0, 1fr)'
root.render(h(React.Fragment, null,
  options.view !== 'dock' && h('div', { id: 'main' }, slot('main', {
    SessionProvider,
    useSessionStatus: select => select(React.useSyncExternalStore(status.subscribe, status.getSnapshot).sessions),
    useSessions: select => select(React.useSyncExternalStore(list.subscribe, list.getSnapshot)),
    renderFactorySlot: options.factory === 'absent' ? undefined : renderFactorySlot,
  })),
  options.view !== 'main' && h('div', { id: 'dock' }, slot('sidebar.right.pane.tab', { sessionId: parentId }))))

window.qa = {
  calls, options, running, approval,
  resolve(kind, id) {
    pending.get(kind + id)(success)
    pending.delete(kind + id)
  },
  append(id, text) { append(id, 'assistant', text) },
  refresh() { list.update({}) },
  unmount() { root.unmount() },
}
