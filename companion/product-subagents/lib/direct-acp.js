import { isTaskMessage } from './bindings.js'
import { parentCwd } from './run.js'

/** Route every registered product child conversation straight to its own CLI agent (ACP, Codex, Claude Code). Parent and auxiliary model calls stay on their existing routes. */
export function registerDirectAcp(ctx, deps) {
  const DIRECT_TYPES = new Set(['acp', 'codex', 'claude'])
  const children = new Map()
  const options = new Map(Object.entries(deps.providers)
    .filter(([name, definition]) => DIRECT_TYPES.has(definition.type) && deps.bridges[name]
      && typeof deps.bridges[name].reconnect === 'function')
    .map(([name]) => [deps.runtimeName(name), name]))

  ctx.on('agent/created', ({ agent }) => {
    const descriptor = agent.session.ownEvents().find(event => event.type === 'subagent/descriptor')
    const product = options.get(descriptor?.data?.provider)
    if (product) children.set(agent.session.id, { agent, product, sentThrough: -1 })
  })
  ctx.on('agent/disposed', ({ agent }) => {
    if (children.get(agent.session.id)?.agent === agent) children.delete(agent.session.id)
  })
  // Outermost middleware sees the final host decision before it is journaled.
  // Match typed injection metadata so user-authored text remains untouched.
  ctx.on('agent/pre-step', async ({ agent }, next) => {
    const decision = await next()
    if (children.get(agent.session.id)?.agent !== agent || decision.kind === 'reject') return decision
    const messages = decision.messages.filter(message => message.source?.kind !== 'agent-instructions')
    return messages.length === decision.messages.length ? decision : { ...decision, messages }
  }, true)
  ctx.on('llm/stream', (request, next) => {
    const child = children.get(request.sessionId)
    if (!child || request.purpose !== undefined) return next()
    return directTurn(child, request.signal, deps)
  }, true)
}

export function latestInput(session, afterSequence) {
  const events = session.ownEvents()
  const turnStart = events.findLastIndex(event => event.type === 'turn/start')
  if (turnStart === -1) throw new Error('ACP 直连缺少正在执行的 DSH 轮次。')
  const messages = events.slice(turnStart + 1).filter(event =>
    event.seq > afterSequence && event.type === 'user/message' && isTaskMessage(event.data))
  const blocks = messages.flatMap(event => event.data.content)
  if (!blocks.length) throw new Error('ACP 直连没有新的消息，未重复发送上一条。')
  if (blocks.some(block => block.type !== 'text')) throw new Error('此 ACP 直连入口目前支持文本消息。')
  const text = blocks.map(block => block.text).join('\n')
  return { text, sequence: messages.at(-1).seq }
}

async function bindingFor(child, deps, signal) {
  const session = child.agent.session
  const childId = session.id
  deps.cancelDispose(childId)
  const live = deps.bindings.get(childId)
  if (live) return live
  const persisted = deps.registry.get(childId)
  const recovered = persisted?.remoteId
    ? { product: persisted.product, sessionId: persisted.remoteId }
    : deps.recoverRemoteSessionId(session)
  if (!recovered || recovered.product !== child.product) {
    throw new Error('找不到该子会话的原生 ACP ID，未自动创建新会话。')
  }
  const bridge = deps.bridges[child.product]
  const cwd = persisted?.cwd || parentCwd(child.agent)
  const remote = await bridge.reconnect(recovered.sessionId, cwd, signal)
  const record = { product: child.product, bridge, remote, settings: persisted?.settings, cwd }
  deps.bindings.set(childId, record)
  return record
}

async function* directTurn(child, signal, deps) {
  const input = latestInput(child.agent.session, child.sentThrough)
  signal?.throwIfAborted()
  const record = await bindingFor(child, deps, signal)
  signal?.throwIfAborted()
  child.sentThrough = input.sequence
  const session = child.agent.session

  // Buffer streaming deltas from the ACP notification callback without making
  // them DSH tool invocations. Only the actual ACP completion ends the turn.
  let chunks = []
  let wake = null
  let done = false
  let outcome
  let failure
  const push = text => {
    chunks.push(text)
    wake?.()
  }
  const cwd = record.cwd || parentCwd(child.agent)
  const submission = record.bridge.submit(record.remote, input.text, signal, cwd, record.settings, push)
    .then(value => { outcome = value }, error => { failure = error })
    .finally(() => {
      try {
        deps.persistRemote(session.id, record, cwd)
      } catch (error) {
        failure ??= error
      }
      done = true
      wake?.()
    })

  let combined = ''
  try {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    while (!done || chunks.length) {
      if (!chunks.length) await new Promise(resolve => { wake = resolve })
      const batch = chunks
      chunks = []
      for (const text of batch) {
        combined += text
        yield { type: 'text-delta', index: 0, text }
      }
    }
    await submission
    if (failure) throw failure
    signal?.throwIfAborted()
    if (outcome.stopReason === 'cancelled') throw new Error('ACP 代理取消了此轮。')
    const block = { type: 'text', text: combined || outcome.text }
    yield { type: 'block-end', index: 0, block }
    yield { type: 'finish', reason: { kind: outcome.stopReason === 'max_tokens' ? 'max-tokens' : 'stop' } }
  } finally {
    await submission
  }
}

