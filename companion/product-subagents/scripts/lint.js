// Adapted from the upstream dsh-plugin-product-subagents MIT lint script.
// Use Node directly, including on Windows; never execute the modules we check.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

let count = 0
function checkDirectory(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) checkDirectory(path)
    if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue
    execFileSync(process.execPath, ['--check', path], { stdio: 'inherit', windowsHide: true })
    count++
  }
}

const root = fileURLToPath(new URL('../', import.meta.url))
for (const directory of ['lib', 'test', 'fixtures', 'scripts']) checkDirectory(join(root, directory))
console.log(`lint ok: ${count} files`)
