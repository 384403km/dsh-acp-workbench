import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createAcpBridge } from '../lib/bridges/acp.js'

const peer = fileURLToPath(new URL('../fixtures/acp-echo.js', import.meta.url))
const cwd = process.cwd()

test('stdio SDK: streamed text, cooperative cancel, deadline and clean session reload', { timeout:20000 }, async t => {
  const bridge = createAcpBridge({ command:process.execPath, args:[peer], timeoutMs:2000 })
  const remote = await bridge.create(cwd)
  t.after(() => bridge.dispose(remote))
  const run = (task, signal, onText) => bridge.submit(remote, task, signal, cwd, {}, onText)
  const chunks = []
  const answer = await run('你好\n🪁', undefined, text => {
    assert.ok(remote.progress.busySince)
    chunks.push(text)
  })
  assert.equal(answer.text, 'echo:你好\n🪁')
  assert.equal(chunks.join(''), answer.text)
  assert.equal(remote.progress.receivedChars, answer.text.length)
  assert.equal(remote.progress.busySince, undefined)

  const ac = new AbortController()
  const aborted = await run('abort', ac.signal, () => ac.abort())
  assert.equal(aborted.stopReason, 'cancelled')
  assert.equal(remote.progress.busySince, undefined)
  assert.equal((await run('again')).text, 'echo:again')

  const old = remote.proc
  await assert.rejects(run('stall'), { name:'TimeoutError' })
  assert.equal(remote.progress.busySince, undefined)
  assert.equal((await run('reopen')).text, 'echo:reopen')
  assert.notEqual(remote.proc, old)
  assert.equal(remote.sessionId, 'local-1')
})

test('stdio SDK: both timeout and abort cover initialization', { timeout:10000 }, async () => {
  const bridge = createAcpBridge({ command:process.execPath, args:[peer, 'stall'], timeoutMs:300 })
  await assert.rejects(bridge.create(cwd), { name:'TimeoutError' })
  const ac = new AbortController()
  const creating = bridge.create(cwd, ac.signal)
  ac.abort()
  await assert.rejects(creating, { name:'AbortError' })
})
