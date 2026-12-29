import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { runCommand } from '../lib/run.js'

const script = fileURLToPath(new URL('../fixtures/process.js', import.meta.url))
const run = (mode, options = {}) => runCommand(process.execPath, [script, mode], {
  allowNonZero: true, timeoutMs: 4000, ...options,
})

test('normal nonzero exits remain inspectable and split UTF-8 survives chunking', async () => {
  let live = ''
  const result = await run('nonzero', { onStdout: chunk => { live += chunk } })
  assert.equal(result.code, 7)
  assert.equal(result.stdout, '你好')
  assert.equal(live, result.stdout)
  assert.equal(result.stderr, '错误')
})

test('already aborted commands reject before any launch', async () => {
  const signal = AbortSignal.abort()
  await assert.rejects(run('nonzero', { signal }), { name: 'AbortError' })
})

test('a multiline prompt longer than a Windows shell command survives stdin verbatim', async () => {
  const input = '--task\r\n%TEXT_DEMO%\t"quoted" & <tag>\n' + '中文🪁'.repeat(4000)
  const result = await run('echo', { env: { TEXT_DEMO: 'not the task' }, input })
  assert.equal(result.code, 0)
  assert.equal(result.stdout, input)
})

test('a partial stdout chunk cannot turn cancellation into a successful result', async () => {
  const controller = new AbortController()
  await assert.rejects(run('hold', {
    signal: controller.signal, onStdout: () => controller.abort(),
  }), { name: 'AbortError' })
})

test('hard timeout rejects even in diagnostic mode', async () => {
  await assert.rejects(run('hold', { timeoutMs: 250 }), { code: 'ETIMEDOUT' })
})
