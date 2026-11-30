import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import * as acp from '@agentclientprotocol/sdk'
import { spawnProduct } from '../run.js'

export function createAcpBridge(options = {}) {
  const command = options.command || 'opencode'
  const args = options.args || ['acp']
  const env = options.env || {}

  function endTransport(proc) {
    proc.stdin.end()
    if (proc.exitCode === null && proc.signalCode === null) proc.kill()
  }

  async function connect(cwd) {
    const launch = process.platform === 'win32' && /\.exe$/i.test(command) ? spawn : spawnProduct
    const proc = launch(command, args, {
      stdio: ['pipe', 'pipe', 'inherit'],
      cwd,
      env: { ...process.env, ...env },
      windowsHide: true,
    })
    const launchFailure = new Promise((_, reject) => proc.once('error', reject))
    const stream = acp.ndJsonStream(Writable.toWeb(proc.stdin), Readable.toWeb(proc.stdout))
    let onText
    let textBuffer = ''
    let progress = {}
    const client = {
      async sessionUpdate({ update }) {
        if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
          textBuffer += update.content.text
          onText?.(update.content.text)
          progress = {
            ...progress,
            lastChunkAt: Date.now(),
            receivedChars: (progress.receivedChars || 0) + update.content.text.length,
            partialPreview: textBuffer.slice(-200),
          }
        }
        if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
          progress = {
            ...progress,
            lastChunkAt: Date.now(),
            ...(update.title ? { lastToolTitle: update.title } : {}),
            ...(update.status ? { lastToolStatus: update.status } : {}),
          }
        }
      },
      async requestPermission() {
        return { outcome: { outcome: 'cancelled' } }
      },
    }
    const connection = new acp.ClientSideConnection(() => client, stream)
    try {
      const init = await Promise.race([
        connection.initialize({ protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} }),
        launchFailure,
      ])
      return {
        kind: 'acp',
        proc,
        connection,
        capabilities: init.agentCapabilities ?? {},
        progressRef: () => progress,
        drainText() {
          const text = textBuffer
          textBuffer = ''
          return text
        },
        setTextListener(listener) { onText = listener },
        resetTurn() {
          textBuffer = ''
          progress = {}
        },
      }
    } catch (error) {
      endTransport(proc)
      throw error
    }
  }

  async function reconnect(sessionId, cwd) {
    const handle = await connect(cwd)
    try {
      const { capabilities, connection } = handle
      const request = { sessionId, cwd, mcpServers: [] }
      if (capabilities.sessionCapabilities?.resume) {
        await connection.resumeSession(request)
      } else if (capabilities.loadSession) {
        await connection.loadSession(request)
      } else {
        throw new Error('Agent does not advertise session/resume or session/load.')
      }
      handle.resetTurn() // session/load can replay prior messages.
      return { ...handle, sessionId }
    } catch (error) {
      endTransport(handle.proc)
      throw new Error(`Cannot reopen ACP session ${sessionId}: ${error.message}`, { cause: error })
    }
  }

  return {
    async create(cwd) {
      const handle = await connect(cwd)
      try {
        const { sessionId } = await handle.connection.newSession({ cwd, mcpServers: [] })
        return { ...handle, sessionId }
      } catch (error) {
        endTransport(handle.proc)
        throw error
      }
    },
    async submit(remote, task, signal, cwd, settings = {}, onText) {
      if (signal?.aborted) return { text: '', stopReason: 'cancelled' }
      if (remote.proc.exitCode !== null || remote.proc.signalCode !== null) {
        Object.assign(remote, await reconnect(remote.sessionId, cwd))
      }
      if (signal?.aborted) return { text: '', stopReason: 'cancelled' }
      const { connection, sessionId } = remote
      remote.resetTurn()
      if (settings.model) {
        try {
          await connection.setSessionConfigOption({ sessionId, configId: 'model', value: settings.model })
        } catch {
          // An agent may keep its existing model if configuration is unsupported.
        }
      }
      if (signal?.aborted) return { text: '', stopReason: 'cancelled' }
      const onAbort = () => { void connection.cancel({ sessionId }).catch(() => {}) }
      signal?.addEventListener('abort', onAbort, { once: true })
      remote.setTextListener(onText)
      try {
        // Transport loss after submission leaves delivery ambiguous. A follow-up
        // can reopen the session explicitly without resending this prompt.
        const result = await connection.prompt({ sessionId, prompt: [{ type: 'text', text: task }] })
        return { text: remote.drainText(), stopReason: result.stopReason === 'end_turn' ? 'completed' : result.stopReason }
      } finally {
        remote.setTextListener(undefined)
        signal?.removeEventListener('abort', onAbort)
      }
    },
    reconnect,
    async dispose(remote) {
      try {
        if (remote.capabilities.sessionCapabilities?.close) {
          await remote.connection.closeSession({ sessionId: remote.sessionId })
        }
      } finally {
        endTransport(remote.proc)
      }
    },
  }
}
