import { isTaskMessage, productResult, recoverRemoteSessionId, sessionEvents } from './bindings.js'

const eventData = event => event.payload ?? event.data ?? event.body ?? {}

function eventTime(event) {
  const value = event.timestamp ?? event.time
  if (typeof value !== 'number' && typeof value !== 'string') return undefined
  return Number.isFinite(new Date(value).getTime()) ? value : undefined
}

function submittedTask(payload) {
  let args = payload.args ?? payload.arguments ?? payload
  if (typeof args === 'string') {
    try { args = JSON.parse(args) } catch { return undefined }
  }
  return typeof args?.task === 'string' ? args.task : undefined
}

/**
 * Fold the tail of one child session's durable events into a compact progress
 * snapshot: last turn, step count, the latest product_submit task, the latest
 * answer text, last activity time, and the pinned product/remote session id
 * (from the PRODUCT_SESSION marker the bridge tool echoes in every result).
 * Schema-tolerant: unknown event shapes are skipped, never thrown on.
 */
export function foldProgress(session, answerLimit = 300) {
  const events = sessionEvents(session)
  if (!Array.isArray(events)) return null
  const out = {
    turn: undefined,
    stepCount: 0,
    lastTask: undefined,
    lastAnswer: undefined,
    lastActivityAt: undefined,
  }
  const start = Math.max(0, events.length - 150)
  for (let i = start; i < events.length; i += 1) {
    const event = events[i]
    if (!event || typeof event.type !== 'string') continue
    const ts = eventTime(event)
    const payload = eventData(event)
    switch (event.type) {
      case 'turn/start': {
        out.lastAnswer = undefined
        out.lastTask = undefined
        out.stopReason = undefined
        if (typeof payload.turn === 'number') out.turn = payload.turn
        if (ts !== undefined) out.lastActivityAt = ts
        break
      }
      case 'turn/end': {
        out.stopReason = payload.reason?.kind ?? payload.stopReason
        if (ts !== undefined) out.lastActivityAt = ts
        break
      }
      case 'step/start': {
        out.stepCount += 1
        if (ts !== undefined) out.lastActivityAt = ts
        break
      }
      case 'user/message': {
        // Direct ACP turns have no product_submit call.
        if (isTaskMessage(payload)) out.lastTask = messageText(payload)?.slice(0, 300)
        if (ts !== undefined) out.lastActivityAt = ts
        break
      }
      case 'assistant/message': {
        const text = messageText(payload)
        if (text) {
          out.lastAnswer = text.slice(0, answerLimit)
          if (ts !== undefined) out.lastActivityAt = ts
        }
        break
      }
      case 'tool/call': {
        if (payload && payload.name === 'product_submit') {
          const task = submittedTask(payload)
          if (task) out.lastTask = task.slice(0, 300)
        }
        if (ts !== undefined) out.lastActivityAt = ts
        break
      }
      case 'tool/result': {
        const result = productResult(events, i)
        const text = messageText(result) ?? (typeof result === 'string' ? result : result?.text)
        if (typeof text === 'string' && text) {
          out.lastAnswer = text.slice(0, answerLimit)
          if (ts !== undefined) out.lastActivityAt = ts
        }
        break
      }
      default:
        break
    }
  }
  const marker = recoverRemoteSessionId({ events })
  if (marker) {
    out.product = marker.product
    out.remoteSessionId = marker.sessionId
  }
  return out
}

/**
 * Fold the tail of a child session's durable events into a compact internal
 * trace: the most recent turn/step boundaries, tool calls (product_submit with
 * the submitted task), and relayed answers, newest last. `assistant/chunk`
 * stream events are skipped so the trace stays readable.
 */
export function foldTrace(session, max = 12) {
  const events = sessionEvents(session)
  if (!Array.isArray(events)) return []
  const trace = []
  for (let i = events.length - 1; i >= 0 && trace.length < max; i -= 1) {
    const event = events[i]
    if (!event || typeof event.type !== 'string') continue
    if (event.type === 'assistant/chunk') continue
    trace.unshift(compactEvent(event))
  }
  return trace
}

function compactEvent(event) {
  const timestamp = eventTime(event)
  const payload = eventData(event)
  let brief
  switch (event.type) {
    case 'turn/start':
      brief = `turn ${payload.turn} start`
      break
    case 'turn/end':
      brief = `turn ${payload.turn} end`
      break
    case 'step/start':
      brief = `step ${payload.turn}.${payload.step}`
      break
    case 'tool/call': {
      const task = payload.name === 'product_submit' && submittedTask(payload)
      if (task) {
        brief = `product_submit: ${task.slice(0, 80)}`
      } else {
        brief = `tool ${payload.name || '?'}`
      }
      break
    }
    case 'assistant/message': {
      const text = messageText(payload)
      brief = text ? `answer: ${text.slice(0, 120)}` : 'assistant message'
      break
    }
    default:
      brief = event.type
  }
  return { at: timestamp !== undefined ? new Date(timestamp).toISOString() : undefined, event: event.type, brief }
}

/** Best-effort token usage fold from assistant/message payloads. */
export function foldTokenUsage(session) {
  const events = sessionEvents(session)
  if (!Array.isArray(events)) return undefined
  let input = 0
  let output = 0
  let cacheRead = 0
  const start = Math.max(0, events.length - 150)
  for (let i = start; i < events.length; i += 1) {
    const event = events[i]
    if (!event || event.type !== 'assistant/message') continue
    const payload = eventData(event)
    const message = payload.message || payload
    const usage = payload.usage ?? message.usage
    if (!usage || typeof usage !== 'object') continue
    const inCount = usage.inputTokens ?? usage.input_tokens
    const outCount = usage.outputTokens ?? usage.output_tokens
    const cacheCount = usage.cacheReadTokens ?? usage.cache_read_input_tokens
    if (Number.isFinite(inCount)) input += inCount
    if (Number.isFinite(outCount)) output += outCount
    if (Number.isFinite(cacheCount)) cacheRead += cacheCount
  }
  if (input === 0 && output === 0 && cacheRead === 0) return undefined
  return { inputTokens: input, outputTokens: output, cacheReadInputTokens: cacheRead }
}

function messageText(payload) {
  const message = (payload && payload.message) || payload
  const content = message && message.content
  if (!Array.isArray(content)) return undefined
  const text = content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
  return text || undefined
}
