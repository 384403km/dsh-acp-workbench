import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'
import { spawnProduct, terminateProduct } from '../run.js'
import { withDeadline, abortError } from '../deadline.js'
import { submitAcpTurn } from './acp-turn.js'

export function createAcpBridge(options = {}) {
  const command = options.command || 'opencode'
  const args = options.args || ['acp']
  const env = options.env || {}
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || 300000)
  const closed = new WeakSet()

  function endTransport(proc) {
    if (closed.has(proc)) return
    closed.add(proc)
    proc.stdin.end()
    if (proc.exitCode === null && proc.signalCode === null) terminateProduct(proc)
    proc.stdout.destroy()
  }

  function disconnected(remote) {
    return closed.has(remote.proc) || remote.connection.signal?.aborted ||
      remote.proc.exitCode !== null || remote.proc.signalCode !== null
  }

  async function open(cwd, signal, previousId) {
    if (signal?.aborted) throw abortError(signal)
    const proc = spawnProduct(command, args, {
      stdio: ['pipe', 'pipe', 'inherit'],
      cwd,
      env: { ...process.env, ...env },
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
    const launchFailure = new Promise((_, reject) => proc.once('error', reject))
    const stream = acp.ndJsonStream(Writable.toWeb(proc.stdin), Readable.toWeb(proc.stdout))
    let onText
    let textBuffer = ''
    const progress = {}
    const client = {
      async sessionUpdate({ update }) {
        if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
          textBuffer += update.content.text
          onText?.(update.content.text)
          Object.assign(progress, {
            lastChunkAt: Date.now(),
            receivedChars: (progress.receivedChars || 0) + update.content.text.length,
            partialPreview: textBuffer.slice(-200),
          })
        }
        if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          Object.assign(progress, {
            lastChunkAt: Date.now(),
            ...(update.title ? { lastToolTitle: update.title } : {}),
            ...(update.status ? { lastToolStatus: update.status } : {}),
          })
        }
      },
      async requestPermission() {
        return { outcome: { outcome: 'cancelled' } }
      },
    }
    const connection = new acp.ClientSideConnection(() => client, stream)
    try {
      const { capabilities, sessionId } = await withDeadline(signal, timeoutMs, async pending => {
        const init = await Promise.race([
          connection.initialize({ protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} }),
          launchFailure,
        ])
        pending.throwIfAborted()
        const capabilities = init.agentCapabilities ?? {}
        if (!previousId) {
          const session = await connection.newSession({ cwd, mcpServers: [] })
          return { capabilities, sessionId: session.sessionId }
        }
        const request = { sessionId: previousId, cwd, mcpServers: [] }
        if (capabilities.sessionCapabilities?.resume) await connection.resumeSession(request)
        else if (capabilities.loadSession) await connection.loadSession(request)
        else throw new Error('Agent does not advertise session/resume or session/load.')
        return { capabilities, sessionId: previousId }
      })
      // session/load may replay messages, but those are not a new answer.
      const resetTurn = () => {
        textBuffer = ''
        for (const key of Object.keys(progress)) delete progress[key]
      }
      resetTurn()
      return {
        kind: 'acp',
        proc,
        connection,
        sessionId,
        capabilities,
        progress,
        progressRef: () => progress,
        drainText() {
          const text = textBuffer
          textBuffer = ''
          return text
        },
        setTextListener(listener) { onText = listener },
        resetTurn,
      }
    } catch (error) {
      endTransport(proc)
      if (previousId && error.name !== 'AbortError' && error.name !== 'TimeoutError') {
        throw new Error(`Cannot reopen ACP session ${previousId}: ${error.message}`, { cause: error })
      }
      throw error
    }
  }

  async function reconnect(sessionId, cwd, signal) {
    if (!sessionId) throw new Error('Cannot reopen ACP without a session ID.')
    return open(cwd, signal, sessionId)
  }

  return {
    create: (cwd, signal) => open(cwd, signal),
    async submit(remote, task, signal, cwd, settings = {}, onText) {
      if (signal?.aborted) return { text: '', stopReason: 'cancelled' }
      if (disconnected(remote)) {
        endTransport(remote.proc)
        Object.assign(remote, await reconnect(remote.sessionId, cwd, signal))
      }
      return submitAcpTurn(remote, task, signal, settings, onText, timeoutMs, endTransport)
    },
    reconnect,
    async dispose(remote) {
      try {
        if (!disconnected(remote) && remote.capabilities.sessionCapabilities?.close) {
          await withDeadline(undefined, Math.min(timeoutMs, 2000),
            () => remote.connection.closeSession({ sessionId: remote.sessionId }))
        }
      } finally {
        endTransport(remote.proc)
      }
    },
  }
}
