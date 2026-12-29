/**
 * childSessionId -> { product, bridge, remote }
 *
 * The binding connects one continuable child (keyed by its durable harness
 * session id) to its live remote product session. It lives in memory, so a
 * process restart loses it; `recoverRemoteSessionId` then replays the child's
 * own log (the `PRODUCT_SESSION:<product>:<id>` marker the bridge tool echoes
 * in every result) so the remote session can be resumed rather than reset.
 */
export const bindings = new Map()

export const MARKER = 'PRODUCT_SESSION:'

/** A resident DSH Session has accessors; a cold observation carries an array. */
export function sessionEvents(session) {
  const owned = session?.ownEvents?.()
  if (Array.isArray(owned)) return owned
  const events = session?.events ?? session?.snapshotEvents?.()
  const start = session?.inheritedEventCount
  return Array.isArray(events) && start > 0 ? events.slice(start) : events
}

// Browser input and send_message are both real instructions. DSH also stores
// workspace context and settlement notices under the same user/message type.
export function isTaskMessage(message) {
  return message?.source?.kind === 'user' || message?.source?.kind === 'agent-message'
}

const eventData = event => event?.payload ?? event?.data ?? event?.body

/** Pair the result with its call, not a task or quoted example in the log. */
export function productResult(events, i) {
  const data = eventData(events[i])
  const result = data?.message ?? data?.result ?? data
  if (result?.isError || data?.error) return undefined
  const name = data?.name ?? result?.name
  if (name !== undefined) return name === 'product_submit' ? result : undefined
  const callId = result?.toolCallId ?? result?.source?.callId ?? data?.callId
  if (callId == null) return result // Older logs have unlabelled tool results.
  for (let j = i - 1; j >= 0 && j >= i - 80; j--) {
    if (events[j]?.type === 'turn/start') break
    if (events[j]?.type !== 'tool/call') continue
    const call = eventData(events[j])
    if (call?.callId === callId) return call.name === 'product_submit' ? result : undefined
  }
}

/**
 * Scan the tail of a session's durable events for the most recent
 * `PRODUCT_SESSION:<product>:<id>` marker. Returns { product, sessionId } or
 * undefined. Only trust the trailing marker written by product_submit, not a
 * marker quoted in a prompt, assistant reply or unrelated tool result.
 */
export function recoverRemoteSessionId(session) {
  const events = sessionEvents(session)
  if (!Array.isArray(events)) return undefined
  const start = Math.max(0, events.length - 80)
  for (let i = events.length - 1; i >= start; i -= 1) {
    if (events[i]?.type !== 'tool/result') continue
    const result = productResult(events, i)
    const text = typeof result === 'string' ? result : result?.text ?? result?.content?.at?.(-1)?.text
    if (typeof text !== 'string') continue
    const trimmed = text.trimEnd()
    const line = trimmed.slice(trimmed.lastIndexOf('\n') + 1)
    if (!line.startsWith(MARKER)) continue
    const match = line.slice(MARKER.length).match(/^([A-Za-z0-9._-]+):([A-Za-z0-9._:-]{6,})$/)
    if (match) return { product: match[1], sessionId: match[2] }
  }
  return undefined
}
