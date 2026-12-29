import { defineTool } from '@deepseek-ai/dsh-tools'
import { stripUndefined } from '../lossless.js'
import { withDeadline } from '../deadline.js'
import { findChildEntry, listDirectChildren, readChildSnapshot } from '../children.js'

// Subscribe before listing: the child can finish while the async catalog
// lookup is pending. Never release an event's contents before confirming it is
// a direct child of this caller, even on a host without scoped notifications.
async function waitForChild(ctx, parentId, childId, signal, timeoutMs) {
  if (signal?.aborted) return { status: 'aborted' }
  let complete
  let ended
  const done = new Promise(resolve => { complete = resolve })
  const off = ctx.on('subagent/end', info => {
    if (info?.id !== childId || (info.parentSessionId && info.parentSessionId !== parentId)) return
    ended ??= info
    complete()
  })
  try {
    return await withDeadline(signal, timeoutMs, async pending => {
      const children = await listDirectChildren(ctx.subagents, parentId, pending).catch(() => [])
      pending.throwIfAborted()
      const child = findChildEntry(children, childId)
      if (!child) return { status: 'unknown' }
      if (!ended && child.activity !== 'inactive') await done
      pending.throwIfAborted()
      const info = ended
      const session = await readChildSnapshot(ctx, childId, pending)
      return { status: info ? 'completed' : 'ready', info, session }
    })
  } catch (error) {
    if (error.name === 'AbortError') return { status: 'aborted' }
    if (error.name === 'TimeoutError') return { status: 'timeout' }
    throw error
  } finally {
    off()
  }
}

/**
 * Wait tool: attach to a continuable child and block until it settles,
 * returning its final answer. Event-driven (subagent/end), never polling.
 */
export function registerProductWait(ctx, deps) {
  const { bindings, registry, foldProgress, foldTrace } = deps
  ctx.tools.register(defineTool({
    name: 'product_wait',
    description: 'Block until the given product subagent finishes (or the timeout elapses), then return its final answer, stop reason, and latest trace. Attaches to a background subagent id returned by product_delegate — no polling needed. Returns immediately with status "ready" when the child already settled, and "timeout"/"aborted" otherwise.',
    parameters: {
      subagent_id: { type: 'string', required: true, description: 'The continuable child session id returned by product_delegate.' },
      timeout_ms: { type: 'number', description: 'Max milliseconds to wait (default 300000, capped 600000).' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const childId = args.subagent_id
      const timeoutMs = Math.min(Math.max(Number(args.timeout_ms) || 300000, 1000), 600000)
      const outcome = await waitForChild(ctx, exec.agent.session.id, childId, exec.signal, timeoutMs)
      if (outcome.status !== 'ready' && outcome.status !== 'completed') {
        return { childId, status: outcome.status }
      }
      const session = outcome.session
      // Waiting promises the entire answer, not the 300-character progress preview.
      const fold = session ? foldProgress(session, Infinity) : null
      const blocks = outcome.info?.lastAssistantMessage
      const answer = Array.isArray(blocks)
        ? blocks.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n')
        : undefined
      const record = bindings.get(childId) ?? registry?.get(childId)
      return stripUndefined({
        childId,
        status: outcome.status,
        stopReason: outcome.info?.stopReason ?? fold?.stopReason,
        answer: answer || fold?.lastAnswer,
        pinnedProduct: record?.product ?? fold?.product,
        remoteSessionId: record?.remote?.sessionId ?? record?.remote?.threadId ?? record?.remoteId ?? fold?.remoteSessionId,
        trace: fold ? foldTrace(session) : undefined,
      })
    },
  }))
}
