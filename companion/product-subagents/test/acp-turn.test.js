import test from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { submitAcpTurn } from '../lib/bridges/acp-turn.js'

function fixture({ acknowledge = true, modelSetup } = {}) {
  const controller = new AbortController()
  const calls = { sent: 0, cancelled: 0, closed: 0 }
  let complete
  const remote = {
    progress: {},
    sessionId: 'acp-session',
    resetTurn() { this.progress.receivedChars = 0 },
    drainText: () => 'answer',
    setTextListener(listener) { this.listener = listener },
    connection: {
      setSessionConfigOption: modelSetup,
      prompt() {
        calls.sent++
        return new Promise(resolve => { complete = resolve })
      },
      async cancel({ sessionId }) {
        assert.equal(sessionId, remote.sessionId)
        calls.cancelled++
        if (acknowledge) complete({ stopReason: 'cancelled' })
      },
    },
  }
  const run = (timeout = 1000) => submitAcpTurn(remote, 'task', controller.signal,
    modelSetup ? { model: 'test' } : {}, () => {}, timeout, () => { calls.closed++ })
  return { run, controller, calls, remote, finish: () => complete({ stopReason: 'end_turn' }) }
}

test('ACP exposes the live turn and releases its listener on a normal response', async () => {
  const { run, controller, calls, remote, finish } = fixture()
  const pending = run()
  assert.ok(remote.progress.busySince)
  assert.equal(typeof remote.listener, 'function')
  await assert.rejects(run(), /already has a pending turn/)
  finish()
  assert.deepEqual(await pending, { text: 'answer', stopReason: 'completed' })
  assert.equal(remote.progress.busySince, undefined)
  assert.equal(remote.listener, undefined)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
  assert.equal(calls.sent, 1)
})

for (const acknowledge of [true, false]) {
  test(`ACP cancellation ${acknowledge ? 'keeps a cooperative' : 'closes an unresponsive'} transport`, async () => {
    const { run, calls, controller, remote } = fixture({ acknowledge })
    const pending = run(100)
    controller.abort()
    assert.deepEqual(await pending, { text: '', stopReason: 'cancelled' })
    assert.deepEqual(calls, { sent: 1, cancelled: 1, closed: acknowledge ? 0 : 1 })
    assert.equal(remote.listener, undefined)
    assert.equal(remote.progress.busySince, undefined)
  })
}

test('an ACP prompt timeout does not retry ambiguous delivery', async () => {
  const { run, calls, remote } = fixture()
  await assert.rejects(run(50), { code: 'ETIMEDOUT' })
  assert.deepEqual(calls, { sent: 1, cancelled: 0, closed: 1 })
  assert.equal(remote.progress.busySince, undefined)
})

test('a slow ACP model change cannot send a prompt after its deadline', async () => {
  let release
  const { run, calls } = fixture({ modelSetup: () => new Promise(resolve => { release = resolve }) })
  await assert.rejects(run(50), { code: 'ETIMEDOUT' })
  release()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.sent, 0)
  assert.equal(calls.closed, 1)
})
