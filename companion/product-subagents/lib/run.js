import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { abortError, timeoutError } from './deadline.js'

/**
 * Cross-platform product CLI launch.
 *
 * On POSIX, spawn the command directly. On Windows, npm-installed CLIs
 * (claude, codex, cbc, opencode, agent, …) are `.cmd`/`.bat` shims that plain
 * `spawn` cannot execute (ENOENT), so the whole invocation is run through
 * `cmd.exe` with verbatim arguments. Product prompts use stdin, never this
 * shell command line (which expands percent variables and has a hard limit).
 */
const IS_WIN = process.platform === 'win32'

/** Only normalize launcher flags: multi-line task bodies travel over stdin. */
export function flattenNewlines(value) {
  return String(value).replace(/\r\n|\r|\n/g, ' ')
}

export function cmdQuote(value) {
  return `"${flattenNewlines(value).replace(/"/g, '\\"')}"`
}

export function winArgs(command, args) {
  // cmd /S /C strips the FIRST and LAST quote character of the whole line,
  // so a bare "codex" prefix becomes codex" and the lookup fails with
  // "'codex\" ...' is not recognized". Wrap the entire invocation in one
  // outer pair of quotes: /S then strips exactly that pair, leaving the
  // per-argument quotes intact for cmd's normal tokenizer.
  const parts = [
    cmdQuote(command),
    ...args.map((raw) => {
      const a = flattenNewlines(raw)
      return /[ "&|<>^()]/.test(a) ? cmdQuote(a) : a
    }),
  ]
  return ['/d', '/s', '/c', '"' + parts.join(' ') + '"']
}

export function spawnProduct(command, args, options) {
  if (!IS_WIN || /\.exe$/i.test(command)) return spawn(command, args, options)
  return spawn('cmd.exe', winArgs(command, args), { ...options, windowsVerbatimArguments: true })
}

export function spawnSyncProduct(command, args, options) {
  if (!IS_WIN || /\.exe$/i.test(command)) return spawnSync(command, args, options)
  return spawnSync('cmd.exe', winArgs(command, args), { windowsHide: true, ...options, windowsVerbatimArguments: true })
}

// Killing just cmd.exe leaves npm shims' actual processes running with our
// pipes open. Target only this invocation's tree (a new process group on POSIX).
export function terminateProduct(child) {
  if (IS_WIN && (child.exitCode != null || child.signalCode != null)) return
  const fallback = () => { try { child.kill('SIGKILL') } catch { /* already gone */ } }
  if (!child.pid) return fallback()
  try {
    if (!IS_WIN) return process.kill(-child.pid, 'SIGKILL')
    const taskkill = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    const killer = spawn(taskkill, ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true, stdio: 'ignore', timeout: 5000,
    })
    killer.once('error', fallback)
    killer.once('exit', code => { if (code !== 0) fallback() })
  } catch {
    fallback()
  }
}

/** A nonzero exit may be diagnostic; cancellation and signal death never are. */
export function runCommand(command, args, options = {}) {
  const { env = {}, cwd, signal, timeoutMs = 300000, onStdout, allowNonZero = false } = options
  if (signal?.aborted) return Promise.reject(abortError(signal))
  return new Promise((resolve, reject) => {
    const child = spawnProduct(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd,
      env: { ...process.env, ...env },
      detached: !IS_WIN,
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let inputError
    let settled = false
    const finish = (error, code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', onAbort)
      if (error) reject(error)
      else resolve({ stdout, stderr, code })
    }
    const cancel = error => {
      if (settled) return
      // Settle independently of close: a descendant may still hold a pipe.
      finish(error)
      terminateProduct(child)
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
    }
    const onAbort = () => cancel(abortError(signal))
    const timer = setTimeout(() => cancel(timeoutError(timeoutMs)), timeoutMs)
    child.on('error', error => finish(error))
    child.on('close', (code, killedBy) => {
      if (settled) return
      if (code === null || killedBy) finish(new Error(`${command} terminated by ${killedBy || 'signal'}`))
      else if (code === 0 && inputError) finish(inputError)
      else if (code === 0 || allowNonZero) finish(null, code)
      else finish(new Error(`${command} exited ${code}: ${(stderr || stdout).slice(0, 600)}`))
    })
    // Decode across pipe chunks; a UTF-8 character can span multiple reads.
    child.stdout.on('error', cancel).setEncoding('utf8').on('data', chunk => {
      if (settled) return
      if (options.captureStdout !== false) stdout += chunk
      if (onStdout) { try { onStdout(chunk) } catch { /* progress is best-effort */ } }
    })
    child.stderr.on('error', cancel).setEncoding('utf8').on('data', chunk => { if (!settled) stderr += chunk })
    // A CLI can reject its flags and exit before consuming a large prompt.
    // Prefer that diagnostic over EPIPE without letting a pipe error crash DSH.
    child.stdin.on('error', error => { inputError = error })
    signal?.addEventListener?.('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()
    else child.stdin.end(options.input)
  })
}

/** Capture CLI identities before cancellation, not just when stdout closes. */
export async function runJsonTurn(remote, command, args, options, onEvent) {
  remote.progress = { busySince: Date.now(), stage: `${remote.kind} running`, receivedChars: 0 }
  let pending = ''
  let failure
  const emit = line => {
    let event
    try { event = JSON.parse(line) } catch { return } // CLIs may also emit plain diagnostics.
    if (!event || typeof event !== 'object') return
    try { onEvent(event) } catch (error) { failure ??= error }
  }
  try {
    const result = await runCommand(command, args, {
      ...options,
      allowNonZero: true, // Return structured CLI errors before generic exit codes.
      onStdout(chunk) {
        remote.progress.lastChunkAt = Date.now()
        remote.progress.receivedChars += chunk.length
        const lines = (pending + chunk).split('\n')
        pending = lines.pop()
        for (const line of lines) emit(line)
      },
    })
    if (pending) emit(pending)
    if (failure) throw failure
    return result
  } finally {
    remote.progress.busySince = undefined
    remote.progress.stage = 'command ended'
  }
}

/** cwd of the delegating parent session, with a safe fallback. */
export function parentCwd(parent) {
  const original = parent?.session?.header?.cwd || process.cwd()
  try {
    return parent?.ctx?.get?.('workingDirectory')?.get(parent.session) || original
  } catch {
    return original
  }
}
