export function abortError(signal) {
  return Object.assign(new Error('Product command aborted', { cause: signal?.reason }), {
    name: 'AbortError', code: 'ABORT_ERR',
  })
}

export function timeoutError(timeoutMs) {
  return Object.assign(new Error(`Product command timed out after ${timeoutMs}ms`), {
    name: 'TimeoutError', code: 'ETIMEDOUT',
  })
}

// One budget for all phases of an operation. Forward cancellation to cooperative
// hosts, but also settle our caller when an old host ignores AbortSignal.
export async function withDeadline(signal, timeoutMs, operation) {
  if (signal?.aborted) throw abortError(signal)
  const controller = new AbortController()
  let interrupt
  const interrupted = new Promise((_, reject) => {
    interrupt = error => {
      reject(error)
      controller.abort(error)
    }
  })
  const abort = () => interrupt(abortError(signal))
  signal?.addEventListener?.('abort', abort, { once: true })
  const timer = setTimeout(() => interrupt(timeoutError(timeoutMs)), timeoutMs)
  try {
    return await Promise.race([interrupted, operation(controller.signal)])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', abort)
  }
}
