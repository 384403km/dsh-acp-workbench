import test from 'node:test'
import assert from 'node:assert/strict'
import { validateConfig } from '../lib/config.js'

test('provider env and arguments stay intact when parsed; custom root keys survive', () => {
  const cfg = {
    directAcp:true, providerNamespace:'demo-1', idleTimeoutMs:0,
    providers:{ demo:{ type:'acp', command:'example', env:{ GREETING:'你好' }, args:['mode'], timeoutMs:1500 } },
    extra:'keep',
  }
  assert.deepEqual(validateConfig(cfg), cfg)
})

test('unknown provider types, malformed env values and invalid limits report their paths', () => {
  assert.throws(() => validateConfig({ providers:{ x:{ type:'typo' } } }), /providers\.x\.type/)
  assert.throws(() => validateConfig({ providers:{ x:{ env:{ BAD:42 } } } }), /providers\.x\.env\.BAD/)
  assert.throws(() => validateConfig({ maxConcurrentChildren:0 }), /maxConcurrentChildren/)
  assert.throws(() => validateConfig({ providers:{ x:{ timeoutMs:0 } } }), /providers\.x\.timeoutMs/)
})
