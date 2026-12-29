import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRoleLibrary, defaultRolesDir } from '../lib/roles.js'
import { createRegistry } from '../lib/registry.js'

function freshDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'product-role-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('an omitted role selects the configured general role; unknown roles never inherit it', () => {
  const roles = createRoleLibrary(defaultRolesDir())
  assert.equal(roles.get().id, 'general')
  assert.equal(roles.get().permissionMode, 'full')
  assert.equal(roles.get('explore').allowDelegation, false)
  for (const id of ['expore', 'constructor', '__proto__', '']) assert.equal(roles.get(id), null)
})

test('unavailable or invalid custom roles cannot silently enable writes or child delegation', t => {
  const dir = freshDir(t)
  writeFileSync(join(dir, 'general.json'), '{"permissionMode":"read-only"}')
  writeFileSync(join(dir, 'wrong.json'), '{"allowDelegation":"false"}')
  writeFileSync(join(dir, 'bad.json'), 'null')
  writeFileSync(join(dir, 'mine.json'), '{"permissionMode":"readonly","allowDelegation":false}')
  const roles = createRoleLibrary(dir)
  for (const source of [roles, createRoleLibrary(join(dir, 'missing'))]) {
    assert.equal(source.get().permissionMode, 'readonly')
    assert.equal(source.get().allowDelegation, false)
    assert.equal(source.get('wrong'), null)
    assert.equal(source.get('bad'), null)
  }
  assert.equal(roles.get('mine').id, 'mine')
})

test('malformed registry roots do not lose the next session or invent keys', t => {
  const path = join(freshDir(t), 'registry.json')
  for (const raw of ['null', '[]', 'true', '"x"', '{']) {
    writeFileSync(path, raw)
    const registry = createRegistry(path)
    assert.equal(registry.get('constructor'), undefined)
    registry.set('child', { remoteId:'kept' })
    assert.equal(createRegistry(path).get('child').remoteId, 'kept')
    registry.remove('child')
    assert.equal(createRegistry(path).get('child'), undefined)
  }
})
