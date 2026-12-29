// Pure helpers shared by the browser bundle and node tests.
// This file is deliberately free of React, DOM, and host imports.

export const WORKBENCH_ID = 'dsh-agent-workbench'
export const WORKBENCH_TAB_KIND = 'agent-workbench'
export const STORAGE_KEY = 'dsh.agent-workbench.v1'
export const ARCHIVED_STORAGE_KEY = 'dsh.agent-workbench.archived.v1'
export const MAX_PANES = 2
export const RETAIN_SOURCE = 'agentWorkbench'
export const SUBAGENT_CHAT_PREFIX = 'dsh-resource://subagentchat/session/'

export function textOf(value) {
  return typeof value === 'string' ? value : ''
}

export function shortId(id, length = 8) {
  const text = textOf(id)
  if (text.length <= length) return text
  return text.slice(0, length)
}

export function displayLabel(entry) {
  const label = textOf(entry && entry.label) || textOf(entry && entry.name)
  if (label !== '') return label
  return shortId(entry && entry.id, 10) || 'subagent'
}

export function modeLabel(mode) {
  switch (mode) {
    case 'continuable': return '可续聊'
    case 'one-shot': return '一次性'
    case 'external': return '外部'
    default: return '类型待加载'
  }
}

export function isLocalChild(entry) {
  return entry !== null && typeof entry === 'object'
    && entry.mode !== 'external'
    && typeof entry.id === 'string'
    && entry.id !== ''
}

export function normalizeCatalog(catalog, runningOf) {
  if (!Array.isArray(catalog)) return []
  const seen = new Set()
  const rows = []
  for (const entry of catalog) {
    if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string' || entry.id === '') continue
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    const running = entry.activity === 'running'
      || (typeof runningOf === 'function' && runningOf(entry.id) === true)
    rows.push({
      id: entry.id,
      label: displayLabel(entry),
      mode: typeof entry.mode === 'string' ? entry.mode : 'unknown',
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
      activity: running ? 'running' : 'inactive',
      local: isLocalChild(entry),
    })
  }
  return rows
}

/** Resolve the durable top-level parent for one session id. */
export function rootSessionId(sessionId, lookup) {
  let current = textOf(sessionId)
  if (current === '') return ''
  const seen = new Set()
  while (current !== '' && !seen.has(current)) {
    seen.add(current)
    const info = typeof lookup === 'function' ? lookup(current) : undefined
    const parent = textOf(info && info.parentId)
      || textOf(info && info.address && info.address.parentSessionId)
    if (parent === '') return current
    current = parent
  }
  return current
}

/** The exact adapter address for one catalog row, when the host published enough facts. */
export function addressOf(parentId, childId, mode) {
  if (mode === 'one-shot' || mode === 'continuable' || mode === 'unknown') {
    return { parentSessionId: parentId, childSessionId: childId, mode }
  }
  return childId
}

export function subagentChatAddress(address) {
  if (address === null || typeof address !== 'object') return ''
  const query = new URLSearchParams({ parent: address.parentSessionId, mode: address.mode })
  return `${SUBAGENT_CHAT_PREFIX}${encodeURIComponent(address.childSessionId)}?${query}`
}

export function defaultOpenIds(catalog, maxPanes = MAX_PANES) {
  const out = []
  for (const entry of catalog) {
    if (!entry.local) continue
    out.push(entry.id)
    if (out.length >= maxPanes) break
  }
  return out
}

export function dedupeIds(ids) {
  const out = []
  const seen = new Set()
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/** Keep saved panes that still exist, and seed the default panes only when nothing valid was saved. */
export function reconcileOpenIds(saved, catalog, maxPanes = MAX_PANES) {
  const valid = new Set(catalog.filter(entry => entry.local).map(entry => entry.id))
  const kept = dedupeIds(saved).filter(id => valid.has(id)).slice(0, maxPanes)
  if (kept.length > 0) return kept
  return defaultOpenIds(catalog, maxPanes)
}

/** Put one child in the focused pane, replacing its occupant when both panes are full. */
export function placeInPane(openIds, childId, focusedPane, maxPanes = MAX_PANES) {
  const current = dedupeIds(openIds).slice(0, maxPanes)
  const existing = current.indexOf(childId)
  if (existing >= 0) return { openIds: current, focusedPane: existing }
  if (current.length < maxPanes) {
    const next = [...current, childId]
    return { openIds: next, focusedPane: next.length - 1 }
  }
  const index = focusedPane === 1 ? 1 : 0
  const next = [...current]
  next[index] = childId
  return { openIds: next, focusedPane: index }
}

export function removeFromPanes(openIds, childId) {
  return dedupeIds(openIds).filter(id => id !== childId)
}

export function emptyWorkbenchState() {
  return { version: 1, lastParentId: '', byParent: {} }
}

/** Defensive localStorage parse; a corrupt value never blocks the workbench. */
export function readWorkbenchState(storage) {
  if (storage === null || storage === undefined || typeof storage.getItem !== 'function') {
    return emptyWorkbenchState()
  }
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (typeof raw !== 'string' || raw === '') return emptyWorkbenchState()
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || parsed.version !== 1) return emptyWorkbenchState()
    const byParent = {}
    if (parsed.byParent !== null && typeof parsed.byParent === 'object') {
      for (const [parentId, value] of Object.entries(parsed.byParent)) {
        if (parentId === '' || value === null || typeof value !== 'object') continue
        byParent[parentId] = {
          openIds: dedupeIds(value.openIds).slice(0, MAX_PANES),
          focusedPane: value.focusedPane === 1 ? 1 : 0,
          activeId: textOf(value.activeId),
          layout: value.layout === 'focus' ? 'focus' : 'split',
          seeded: value.seeded === true,
          updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
        }
      }
    }
    return {
      version: 1,
      lastParentId: textOf(parsed.lastParentId),
      byParent,
    }
  } catch (_error) {
    return emptyWorkbenchState()
  }
}

export function stateForParent(state, parentId) {
  const value = state && state.byParent ? state.byParent[parentId] : undefined
  if (value === undefined) {
    return { openIds: [], focusedPane: 0, activeId: '', layout: 'split', seeded: false, updatedAt: 0 }
  }
  return { seeded: value.seeded === true, ...value }
}

export function writeWorkbenchState(storage, state) {
  if (storage === null || storage === undefined || typeof storage.setItem !== 'function') return
  try {
    const parents = Object.entries(state.byParent || {})
      .sort((left, right) => (right[1].updatedAt || 0) - (left[1].updatedAt || 0))
      .slice(0, 20)
    storage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      lastParentId: textOf(state.lastParentId),
      byParent: Object.fromEntries(parents),
    }))
  } catch (_error) {
    // A full/blocked localStorage is a presentation downgrade, never a crash.
  }
}

export function updateParentState(state, parentId, patch) {
  const current = stateForParent(state, parentId)
  const next = { ...current, ...patch, updatedAt: Date.now() }
  return {
    version: 1,
    lastParentId: parentId || state.lastParentId,
    byParent: { ...state.byParent, [parentId]: next },
  }
}

/**
 * Turn one child's lifecycle facts into the two-phase stop presentation.
 * A request is not an ending: only `running === false` proves the turn closed.
 */
export function deriveStopStatus({ running, stopRequest, lastTurnCompleted }) {
  if (stopRequest && stopRequest.phase === 'error') {
    return { key: 'stop-error', label: '停止失败', detail: stopRequest.message || '停止请求未被宿主接受', tone: 'bad' }
  }
  if (running) {
    if (stopRequest && stopRequest.phase === 'requesting') {
      return { key: 'stop-requesting', label: '正在请求停止', detail: '等待宿主受理', tone: 'warn' }
    }
    if (stopRequest && stopRequest.phase === 'accepted') {
      return { key: 'stopping', label: '停止已请求 · 仍在运行', detail: '宿主已受理，等待 turn/end', tone: 'warn' }
    }
    return { key: 'running', label: '运行中', detail: '工具与消息实时流入', tone: 'ok' }
  }
  if (stopRequest && stopRequest.phase === 'accepted') {
    return { key: 'stopped', label: '已实际结束', detail: '停止请求后观察到子会话退出运行', tone: 'muted' }
  }
  if (lastTurnCompleted === false) {
    return { key: 'ended-abnormal', label: '异常结束', detail: '宿主标记最近一轮未正常完成', tone: 'bad' }
  }
  if (lastTurnCompleted === true) {
    return { key: 'completed', label: '已完成', detail: '结果由宿主回报原父会话', tone: 'done' }
  }
  return { key: 'idle', label: '空闲', detail: '尚无闭合轮次', tone: 'muted' }
}

export function formatAge(timestamp, now = Date.now()) {
  if (typeof timestamp !== 'number' || timestamp <= 0) return '刚刚'
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000))
  if (seconds < 45) return `${seconds}s 前`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m 前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h 前`
  return `${Math.round(hours / 24)}d 前`
}

export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '…'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${seconds % 60}s`
}

function blocksOf(content) {
  if (!Array.isArray(content)) return []
  return content.filter(block => block !== null && typeof block === 'object')
}

export function messageParts(content) {
  const text = []
  const reasoning = []
  const tools = []
  let images = 0
  let files = 0
  for (const block of blocksOf(content)) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text !== '') text.push(block.text)
    else if (block.type === 'reasoning' && typeof block.text === 'string' && block.text !== '') reasoning.push(block.text)
    else if (block.type === 'tool-call') {
      tools.push({
        id: textOf(block.id) || `call-${tools.length}`,
        name: textOf(block.name) || 'tool',
        args: textOf(block.arguments),
      })
    } else if (block.type === 'image') images += 1
    else if (block.type === 'file') files += 1
  }
  return {
    text: text.join('\n\n').trim(),
    reasoning: reasoning.join('\n\n').trim(),
    tools,
    images,
    files,
  }
}

export function toolSummary(name, rawArguments) {
  let args = rawArguments
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch (_error) { args = undefined }
  }
  const label = textOf(name) || 'tool'
  if (args === null || typeof args !== 'object') return label
  const detail = textOf(args.command)
    || textOf(args.file_path)
    || textOf(args.path)
    || textOf(args.pattern)
    || textOf(args.query)
    || textOf(args.description)
    || textOf(args.url)
  return detail === '' ? label : `${label} · ${detail.length > 120 ? `${detail.slice(0, 117)}…` : detail}`
}

function entryEvent(entry) {
  if (entry === null || typeof entry !== 'object') return null
  if (entry.type === 'event' && entry.event !== null && typeof entry.event === 'object') {
    return { event: entry.event, transient: false }
  }
  if (entry.type === 'transient' && entry.event !== null && typeof entry.event === 'object') {
    return { event: entry.event, transient: true }
  }
  if (typeof entry.type === 'string' && entry.data !== undefined) {
    return { event: entry, transient: false }
  }
  return null
}

/**
 * Fold a Session event window into a compact, React-free transcript.
 * The native conversation renderer is preferred; this fold backs the explicit
 * degraded pane and its tests.
 */
export function foldTranscript(entries, options = {}) {
  const limit = Number.isSafeInteger(options.limit) && options.limit > 0 ? options.limit : 200
  const nodes = []
  const toolByCall = new Map()
  const liveByAttempt = new Map()
  let synthetic = 0

  const push = node => {
    synthetic += 1
    const stored = { key: `n${synthetic}`, ...node }
    nodes.push(stored)
    // Pending attempts can disappear together on the next final message.
    const retain = limit + liveByAttempt.size
    if (nodes.length > retain + limit) nodes.splice(0, nodes.length - retain)
    return stored
  }
  const findTool = callId => {
    const direct = toolByCall.get(callId)
    if (direct !== undefined) return direct
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      if (nodes[index].kind === 'tool' && nodes[index].callId === callId) {
        toolByCall.set(callId, nodes[index])
        return nodes[index]
      }
    }
    return undefined
  }
  const clearLive = () => {
    for (const node of liveByAttempt.values()) {
      const index = nodes.indexOf(node)
      if (index >= 0) nodes.splice(index, 1)
    }
    liveByAttempt.clear()
  }

  for (const raw of Array.isArray(entries) ? entries : []) {
    const wrapped = entryEvent(raw)
    if (wrapped === null) continue
    const event = wrapped.event
    const type = textOf(event.type)
    const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
    const time = typeof event.time === 'number' ? event.time : 0

    if (wrapped.transient) {
      if (type !== 'assistant/live-chunk') continue
      const attemptId = textOf(data.attemptId) || 'live'
      let node = liveByAttempt.get(attemptId)
      if (node === undefined) {
        node = { key: `live-${attemptId}`, kind: 'live', text: '', reasoning: '', time }
        liveByAttempt.set(attemptId, node)
        nodes.push(node)
      }
      const chunk = data.chunk !== null && typeof data.chunk === 'object' ? data.chunk : {}
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') node.text += chunk.text
      else if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') node.reasoning += chunk.text
      continue
    }

    switch (type) {
      case 'user/message': {
        const parts = messageParts(data.content)
        if (parts.text === '' && parts.images === 0 && parts.files === 0) break
        push({
          kind: 'user',
          text: parts.text,
          images: parts.images,
          files: parts.files,
          source: textOf(data.source && data.source.kind),
          time,
        })
        break
      }
      case 'assistant/message': {
        clearLive()
        const parts = messageParts(data.message && data.message.content)
        if (!parts.text && !parts.reasoning && !parts.tools.length && !parts.images && !parts.files) break
        const node = {
          kind: 'assistant',
          text: parts.text,
          reasoning: parts.reasoning,
          images: parts.images,
          files: parts.files,
          tools: [],
          interrupted: data.interrupted === true,
          time,
        }
        for (const tool of parts.tools) {
          const toolNode = {
            key: `tool-${tool.id}-${synthetic}`,
            kind: 'tool',
            callId: tool.id,
            name: tool.name,
            args: tool.args,
            summary: toolSummary(tool.name, tool.args),
            status: 'running',
            result: '',
            isError: false,
            time,
          }
          node.tools.push(tool.id)
          toolByCall.set(tool.id, push(toolNode))
        }
        push(node)
        break
      }
      case 'tool/call': {
        const callId = textOf(data.callId) || `call-${synthetic}`
        if (findTool(callId) !== undefined) break
        const toolNode = {
          key: `tool-${callId}`,
          kind: 'tool',
          callId,
          name: textOf(data.name) || 'tool',
          args: textOf(data.arguments),
          summary: toolSummary(data.name, data.arguments),
          status: 'running',
          result: '',
          isError: false,
          time,
        }
        toolByCall.set(callId, push(toolNode))
        break
      }
      case 'tool/result': {
        const message = data.message !== null && typeof data.message === 'object' ? data.message : {}
        const callId = textOf(message.toolCallId) || textOf(data.callId)
        const target = findTool(callId)
        const resultParts = messageParts(message.content)
        if (target !== undefined) {
          target.status = message.isError === true ? 'error' : 'done'
          target.isError = message.isError === true
          target.result = resultParts.text
        } else {
          push({
            kind: 'tool',
            callId,
            name: 'tool',
            args: '',
            summary: 'tool result',
            status: message.isError === true ? 'error' : 'done',
            result: resultParts.text,
            isError: message.isError === true,
            time,
          })
        }
        break
      }
      case 'approval/asked': {
        push({
          kind: 'approval',
          status: 'asked',
          text: `审批请求 · ${textOf(data.toolName) || 'tool'}`,
          reason: textOf(data.reason),
          time,
        })
        break
      }
      case 'approval/decided': {
        push({
          kind: 'approval',
          status: 'decided',
          text: `审批结果 · ${textOf(data.outcome) || 'unknown'}`,
          time,
        })
        break
      }
      case 'turn/end': {
        clearLive()
        const reason = textOf(data.reason && data.reason.kind) || 'completed'
        push({ kind: 'turn', status: reason, text: reason === 'completed' ? '本轮完成' : `本轮结束 · ${reason}`, time })
        break
      }
      default:
        break
    }
  }

  const visible = nodes.slice(-limit)
  const total = synthetic + liveByAttempt.size
  return { nodes: visible, total, truncated: total > visible.length }
}

// ---- right-sidebar dock list + archive helpers ---------------------------------

/** Dedupe archived session ids read from either the host snapshot or localStorage. */
export function normalizeArchivedIds(value) {
  const out = []
  const seen = new Set()
  for (const id of Array.isArray(value) ? value : []) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/** Defensive localStorage read of the local archived-id fallback. */
export function readArchivedIds(storage) {
  if (storage === null || storage === undefined || typeof storage.getItem !== 'function') return []
  try {
    const raw = storage.getItem(ARCHIVED_STORAGE_KEY)
    if (typeof raw !== 'string' || raw === '') return []
    const parsed = JSON.parse(raw)
    return normalizeArchivedIds(parsed)
  } catch (_error) {
    return []
  }
}

export function writeArchivedIds(storage, ids) {
  if (storage === null || storage === undefined || typeof storage.setItem !== 'function') return false
  try {
    storage.setItem(ARCHIVED_STORAGE_KEY, JSON.stringify(normalizeArchivedIds(ids)))
    return true
  } catch (_error) {
    return false
  }
}

/** Whether one session id is archived, accepting a Set or an id array. */
export function isArchived(id, archivedIds) {
  if (typeof id !== 'string' || id === '') return false
  if (archivedIds instanceof Set) return archivedIds.has(id)
  return Array.isArray(archivedIds) && archivedIds.includes(id)
}

/**
 * Split a normalized catalog into the rows the workbench treats as active and
 * the archived rows it still lists (greyed, restorable) separately.
 */
export function partitionCatalog(catalog, archivedIds) {
  const active = []
  const archived = []
  for (const entry of Array.isArray(catalog) ? catalog : []) {
    if (entry === null || typeof entry !== 'object') continue
    if (isArchived(entry.id, archivedIds)) archived.push(entry)
    else active.push(entry)
  }
  return { active, archived }
}

/**
 * The role tag a product-subagent row shows: `code-review: …` becomes
 * `code-review`; a plain label survives whole.
 */
export function roleLabel(entry) {
  const label = textOf(entry && entry.label) || textOf(entry && entry.name)
  const colon = label.indexOf(':')
  if (colon > 0) {
    const role = label.slice(0, colon).trim()
    if (role !== '') return role
  }
  return displayLabel(entry)
}

/**
 * Short backend name for a provider route (`product-subagents:codex` → `codex`,
 * `@scope/claude-code` → `claude`). An unknown route keeps its tail verbatim.
 */
export function backendLabel(provider) {
  const value = textOf(provider).trim()
  if (value === '') return ''
  const tail = value.includes(':') ? value.slice(value.lastIndexOf(':') + 1) : value
  const key = (tail.includes('/') ? tail.slice(tail.lastIndexOf('/') + 1) : tail).toLowerCase()
  switch (key) {
    case 'claude-code':
    case 'claude':
      return 'claude'
    case 'codex':
      return 'codex'
    case 'acp':
      return 'acp'
    default:
      return key === '' ? '' : tail
  }
}

/** The provider route the child's model-selection projection recorded, if any. */
export function providerOf(projectionValues) {
  const selection = projectionValues && projectionValues.modelSelection
  if (selection === null || selection === undefined || typeof selection !== 'object') return ''
  const chosen = selection.next || selection.lastUsed
  return textOf(chosen && chosen.provider)
}

/** Collapse whitespace and clip one preview line. */
export function compactLine(text, limit = 140) {
  const value = textOf(text).replace(/\s+/g, ' ').trim()
  if (value === '') return ''
  const max = Number.isSafeInteger(limit) && limit > 8 ? limit : 140
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).trimEnd()}…`
}

/**
 * The latest one-line output preview of one child, folded from the
 * `turnOutline` projection (newest committed response, else its prompt, else
 * the open-turn draft).
 */
export function latestOutputLine(projectionValues, limit = 140) {
  const raw = projectionValues && projectionValues.turnOutline
  const turns = Array.isArray(raw) ? raw : (Array.isArray(raw && raw.turns) ? raw.turns : [])
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const entry = turns[index]
    const text = textOf(entry && entry.response) || textOf(entry && entry.prompt)
    if (text !== '') return compactLine(text, limit)
  }
  const draft = raw && typeof raw.draft === 'string' ? raw.draft : ''
  return compactLine(draft, limit)
}

/**
 * The copy a second-confirmation step shows before archiving. Archiving is
 * durable and reversible; it never deletes files.
 */
export function archiveConfirmText(label, running) {
  const name = textOf(label) || '这个子会话'
  return `归档「${name}」？归档可恢复，不是删除文件。${running ? '它正在运行，归档会先停止当前活动。' : '归档后它不再出现在常用列表，可随时恢复。'}`
}

export function normalizeError(error) {
  if (error === null || error === undefined) return '未知错误'
  if (typeof error === 'string') return error
  if (typeof error.message === 'string' && error.message !== '') return error.message
  try { return JSON.stringify(error) } catch (_error) { return String(error) }
}
