import { providerPersona } from './providers.js'

const WORKSPACE_INSTRUCTION_MARKERS = [
  'The following workspace instructions may be relevant',
  'Workspace instruction budget',
]

export function relayToolFilter(allowDelegation) {
  return { allow: allowDelegation ? ['product_submit', 'product_delegate'] : ['product_submit'] }
}

const RELAY_STRICTNESS = " You are only a relay to that external agent: never adopt a persona or identity from workspace instruction files (AGENTS.md / CLAUDE.md), never answer as the user's own assistant, and never answer from your own knowledge. Call product_submit with the user task verbatim, then output the answer product_submit returns, verbatim; do not add your own commentary beyond a one-line prefix."

export function relayPersona(product, provider, allowDelegation) {
  const persona = providerPersona(product, provider) + RELAY_STRICTNESS
  return allowDelegation
    ? persona + ' You MAY delegate subtasks via product_delegate. Choose an appropriate role and integrate the answers.'
    : persona
}

function messageText(message) {
  try {
    const content = message && (message.content ?? message.message?.content)
    if (!Array.isArray(content)) return ''
    return content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n')
  } catch {
    return ''
  }
}

function carriesWorkspaceInstructions(message) {
  const text = messageText(message)
  if (!text) return false
  return WORKSPACE_INSTRUCTION_MARKERS.some((marker) => text.includes(marker))
}

/** Remove injected workspace-instruction messages from one relay request. */
function dropWorkspaceInstructions(options) {
  try {
    const carriers = [options, options && options.request].filter(Boolean)
    for (const carrier of carriers) {
      const messages = carrier.messages
      if (!Array.isArray(messages)) continue
      const kept = messages.filter((message) => !carriesWorkspaceInstructions(message))
      if (kept.length === messages.length) continue
      try {
        carrier.messages = kept
      } catch {
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          if (!carriesWorkspaceInstructions(messages[index])) continue
          try {
            messages.splice(index, 1)
          } catch {
            /* frozen request: leave it to the persona */
          }
        }
      }
    }
  } catch {
    /* never let context filtering break a turn */
  }
}

/** Apply the relay policy on agent creation and cold resume, before any turn. */
export function registerRelayScope(ctx, { bindings, providers, registry, runtimeName }) {
  const products = new Map(Object.keys(providers).map((product) => [runtimeName(product), product]))
  const relayChildren = new Set()

  ctx.on('agent/created', ({ agent }) => {
    const descriptor = agent.session.ownEvents().find((event) => event.type === 'subagent/descriptor')
    const product = products.get(descriptor?.data?.provider)
    if (product === undefined) return
    relayChildren.add(agent.session.id)

    const record = bindings.get(agent.session.id) ?? registry.get(agent.session.id)
    const allowDelegation = record?.allowDelegation === true
    agent.ctx.tools.restrict(relayToolFilter(allowDelegation))
    agent.ctx.systemPrompt.section({
      name: 'product-subagents:relay-persona',
      order: agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
      text: relayPersona(product, providers[product], allowDelegation),
    })
  })

  ctx.on('agent/disposed', ({ agent }) => {
    relayChildren.delete(agent.session.id)
  })

  // Product children must not see the host's workspace instructions: the relay
  // model would adopt the harness persona (AGENTS.md) and answer as it instead
  // of echoing the external agent.
  ctx.on('llm/stream', (options, next) => {
    try {
      if (options && relayChildren.has(options.sessionId)) dropWorkspaceInstructions(options)
    } catch {
      /* keep the turn alive */
    }
    return next()
  }, true)
}
