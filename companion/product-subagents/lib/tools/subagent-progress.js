import { defineTool } from '@deepseek-ai/dsh-tools'
import { stripUndefined } from '../lossless.js'
import { findChildEntry, listDirectChildren, readChildSnapshot } from '../children.js'

/** Progress tool: latest status, internal trace, token usage of one child. */
export function registerSubagentProgress(ctx, deps) {
  const { bindings, registry, foldProgress, foldTrace, foldTokenUsage } = deps
  ctx.tools.register(defineTool({
    name: 'subagent_progress',
    description: 'Report the latest progress of one product subagent: lifecycle status, the pinned product and remote session, the current/last task, the latest answer, and live activity while a turn is in flight.',
    parameters: {
      subagent_id: { type: 'string', required: true, description: 'The child session id returned by product_delegate.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const childId = args.subagent_id
      let listStatus = null
      try {
        const children = await listDirectChildren(ctx.subagents, exec.agent.session.id, exec.signal)
        const me = findChildEntry(children, childId)
        if (me) listStatus = { activity: me.activity, mode: me.mode, hasChildren: me.hasChildren, label: me.label }
      } catch {
        listStatus = null
      }
      if (!listStatus) return { childId, status: 'unknown' }
      const record = bindings.get(childId) ?? registry?.get(childId)
      const session = await readChildSnapshot(ctx, childId, exec.signal)
      const fold = session ? foldProgress(session) : null
      const remoteId = record?.remote?.sessionId ?? record?.remote?.threadId ?? record?.remoteId
      const inFlight = record?.remote?.progress?.busySince
        ? { ...record.remote.progress, busySince: new Date(record.remote.progress.busySince).toISOString() }
        : undefined
      return stripUndefined({
        childId,
        status: listStatus.activity,
        mode: listStatus.mode,
        label: listStatus.label,
        pinnedProduct: record ? record.product : (fold && fold.product) || undefined,
        remoteSessionId: remoteId || (fold && fold.remoteSessionId) || undefined,
        // model: explicit override, else inherited from the product's own config
        model: record && record.settings && record.settings.model
          ? record.settings.model
          : 'inherit (product default)',
        reasoningEffort: record && record.settings && record.settings.reasoningEffort
          ? record.settings.reasoningEffort
          : 'inherit (product default)',
        turn: fold ? fold.turn : undefined,
        stepCount: fold ? fold.stepCount : 0,
        lastTask: fold ? fold.lastTask : undefined,
        lastAnswer: fold ? fold.lastAnswer : undefined,
        lastActivityAt: fold?.lastActivityAt !== undefined ? new Date(fold.lastActivityAt).toISOString() : undefined,
        tokenUsage: session ? foldTokenUsage(session) : undefined,
        // internal trace: recent turn/step/tool/answer events from the child's own log
        trace: session ? foldTrace(session) : undefined,
        inFlight,
      })
    },
  }))
}
