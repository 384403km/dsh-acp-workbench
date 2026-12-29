import { runJsonTurn } from '../run.js'

/**
 * Codex bridge: one `codex exec --json` invocation per message. The first
 * call starts a fresh session; the JSONL event stream carries the thread id
 * (`thread.started`), which later calls resume via the `exec resume
 * <thread_id>` subcommand (0.147 moved resume to a subcommand — a plain
 * `--resume` flag no longer parses). `--skip-git-repo-check` keeps the CLI
 * working outside a git checkout. Model / reasoning effort pass through as
 * `-c model=…` / `-c model_reasoning_effort=…` (the same keys as
 * ~/.codex/config.toml).
 *
 * Note: the JSONL event names target codex-cli 0.147.0, with a fallback for
 * older underscore event shapes and plain-text output.
 */
export function createCodexBridge(options = {}) {
  const command = options.command || 'codex'
  const env = options.env || {}
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 300000)
  return {
    async create() {
      return { kind: 'codex', threadId: undefined, progress: {} }
    },
    async submit(remote, task, signal, cwd, settings = {}) {
      const args = ['exec', '--json', '--skip-git-repo-check']
      if (settings.model) args.push('-c', `model=${settings.model}`)
      if (settings.reasoningEffort) args.push('-c', `model_reasoning_effort=${settings.reasoningEffort}`)
      // Product permission mode (applies to the remote agent, never the relay):
      //   readonly -> read-only sandbox
      //   full     -> bypass approvals and sandbox (dangerous, role-gated)
      //   default  -> the product's own configured sandbox
      if (settings.permissionMode === 'readonly') args.push('-s', 'read-only')
      else if (settings.permissionMode === 'full') args.push('--dangerously-bypass-approvals-and-sandbox')
      if (remote.threadId) {
        args.push('resume', remote.threadId)
      }
      // Both exec and exec resume accept '-' as the explicit stdin prompt.
      args.push('-')
      let text = ''
      let diagnostic
      let started = false
      let completed = false
      const options = { env, signal, cwd, timeoutMs, input: task }
      const { stdout, stderr, code } = await runJsonTurn(remote, command, args, options, event => {
        const { type, payload = {} } = event
        // Capture session identity as the stream begins, including older CLI shapes.
        const id = type === 'thread.started' ? event.thread_id : type === 'thread_started' ? payload?.thread_id : undefined
        if (typeof id === 'string' && id) {
          if (remote.threadId && remote.threadId !== id) throw new Error('codex thread ID changed unexpectedly')
          remote.threadId = id
        }
        if (type === 'turn.started') started = true
        if (type === 'turn.completed') completed = true
        if (type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
          if (event.item.phase === 'final_answer') text = event.item.text
          else if (event.item.phase !== 'commentary') text += event.item.text
        }
        if (type === 'agent_message' && typeof payload?.text === 'string') text += payload.text
        if (type === 'run_result' && typeof payload?.result === 'string') text = payload.result
        // Transport retries may report an error before a successful turn.completed.
        if (type === 'error' && typeof event.message === 'string') diagnostic = event.message
        if (type === 'turn.failed') throw new Error(`codex: ${event.error?.message || 'turn failed'}`)
      })
      if (diagnostic && (!completed || code !== 0)) throw new Error(`codex: ${diagnostic}`)
      if (code !== 0) throw new Error(`codex exited ${code}: ${(stderr || stdout).slice(0, 400)}`)
      if (started && !completed) throw new Error('codex returned an incomplete turn')
      if (!text && !completed) {
        const plain = stdout.split('\n').filter((l) => l.trim() && !l.trim().startsWith('{')).join('\n').trim()
        if (plain) text = plain
        else throw new Error('codex returned no final result')
      }
      return { text, stopReason: 'completed' }
    },
    async reconnect(sessionId) {
      return { kind: 'codex', threadId: sessionId, progress: {} }
    },
    async dispose() {
      // each submission is a separate process; nothing to tear down
    },
  }
}
