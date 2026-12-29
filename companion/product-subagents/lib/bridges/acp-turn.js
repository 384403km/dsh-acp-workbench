import { withDeadline } from '../deadline.js'

/** One prompt owns the transport until completion or acknowledged cancellation.
 * A lost transport can be reopened on the next call, never replay this prompt. */
export async function submitAcpTurn(remote, task, signal, settings, onText, timeoutMs, endTransport) {
  const { connection, sessionId, progress } = remote
  if (progress.busySince !== undefined) throw new Error('ACP session already has a pending turn')
  remote.resetTurn()
  Object.assign(progress, { busySince: Date.now(), stage: 'acp running', receivedChars: 0 })
  let prompt
  try {
    return await withDeadline(signal, timeoutMs, async pending => {
      if (settings.model) {
        try {
          await connection.setSessionConfigOption({ sessionId, configId: 'model', value: settings.model })
        } catch {
          // Unsupported model settings leave the agent's own model in place.
        }
        pending.throwIfAborted()
      }
      remote.setTextListener(onText)
      prompt = connection.prompt({ sessionId, prompt: [{ type: 'text', text: task }] })
      const result = await prompt
      pending.throwIfAborted()
      return { text: remote.drainText(), stopReason: result.stopReason === 'end_turn' ? 'completed' : result.stopReason }
    })
  } catch (error) {
    if (error.name !== 'TimeoutError' && error.name !== 'AbortError') throw error
    remote.setTextListener(undefined)
    if (prompt && error.name === 'AbortError') {
      try {
        // A well-behaved ACP server remains resumable after session/cancel.
        // A server ignoring that notification must not wedge the next turn.
        void connection.cancel({ sessionId }).catch(() => {})
        await withDeadline(undefined, Math.min(timeoutMs, 300), () => prompt)
      } catch {
        endTransport(remote.proc)
      }
    } else {
      endTransport(remote.proc)
    }
    if (error.name === 'AbortError') return { text: '', stopReason: 'cancelled' }
    throw error
  } finally {
    remote.setTextListener(undefined)
    progress.busySince = undefined
    progress.stage = 'command ended'
  }
}
