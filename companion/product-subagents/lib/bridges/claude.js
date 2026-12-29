import { runJsonTurn } from '../run.js'

/**
 * The CLI's system/init event identifies this particular process's session
 * before the turn finishes. Never guess by the newest workspace JSONL file:
 * several agents (and the user) can work in one directory at the same time.
 */
export function createClaudeBridge(options = {}) {
  const command = options.command || 'claude'
  const env = options.env || {}
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 300000)
  return {
    async create() {
      return { kind: 'claude', sessionId: undefined, progress: {} }
    },
    async submit(remote, task, signal, cwd, settings = {}) {
      const args = ['-p', '--output-format', 'stream-json', '--verbose']
      if (settings.model) args.push('--model', settings.model)
      if (settings.reasoningEffort) args.push('--effort', settings.reasoningEffort)
      // Product permission mode (applies to the remote agent, never the relay):
      //   readonly -> plan mode (read-only exploration)
      //   full     -> bypass all permission checks
      //   default  -> the product's own configured defaults
      if (settings.permissionMode === 'readonly') args.push('--permission-mode', 'plan')
      else if (settings.permissionMode === 'full') args.push('--dangerously-skip-permissions')
      if (remote.sessionId) args.push('--resume', remote.sessionId)
      let result
      // -p accepts text from stdin. Do not let cmd.exe interpret the prompt.
      // The verbose stream may include large tool results. Retain only the final reply.
      const options = { env, signal, cwd, timeoutMs, input: task, captureStdout: false }
      const { code, stderr } = await runJsonTurn(remote, command, args, options, event => {
        const init = event.type === 'system' && event.subtype === 'init'
        // Also accept a single JSON result from a compatible CLI wrapper.
        const final = event.type === 'result' || (!event.type && ('result' in event || 'text' in event || 'is_error' in event))
        if (!init && !final) return
        if (typeof event.session_id === 'string' && event.session_id) {
          if (remote.sessionId && remote.sessionId !== event.session_id) throw new Error('claude session ID changed unexpectedly')
          remote.sessionId = event.session_id
        }
        if (final) result = event
      })
      if (result?.is_error || result?.subtype?.startsWith?.('error_')) {
        const errors = Array.isArray(result.errors) && result.errors.join('; ')
        throw new Error(String(result.error || result.result || errors || 'claude returned an error'))
      }
      if (code !== 0) throw new Error(`claude exited ${code}: ${stderr.slice(0, 400)}`)
      if (!result) throw new Error('claude returned no final result')
      const text = String(result.result ?? result.text ?? '').trim()
      return { text, stopReason: 'completed' }
    },
    async reconnect(sessionId) {
      return { kind: 'claude', sessionId, progress: {} }
    },
    async dispose() {
      // each submission is a separate process; nothing to tear down
    },
  }
}
