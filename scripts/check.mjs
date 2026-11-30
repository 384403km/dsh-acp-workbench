import { readFile, access } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { compose } from './build.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const failures = []

function fail(message) {
  failures.push(message)
}

const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
if (manifest.dsh?.bundle?.patch !== './cordis.patch.yml') fail('package.json must declare dsh.bundle.patch')
if (manifest.dsh?.client?.platform !== 'web') fail('package.json must declare the web client platform')
if (!Array.isArray(manifest.dsh?.client?.inject)) fail('package.json must declare client inject edges')
if (!manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-sidebar-right')) fail('package.json must inject the right-sidebar client package')
if (!manifest.exports?.['./client']) fail('package.json must export ./client')
if (manifest.main !== 'lib/index.js') fail('package.json main must be lib/index.js')

const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
if (!/id:\s*agent-workbench/.test(patch)) fail('cordis.patch.yml must insert agent-workbench')
if (!/name:\s*'dsh-plugin-agent-workbench'/.test(patch)) fail('cordis.patch.yml must name this package')

const generated = await compose()
let current = ''
try { current = await readFile(join(root, 'lib', 'client.js'), 'utf8') } catch (_error) { /* missing is stale */ }
if (generated !== current) fail('lib/client.js is stale; run npm run build')

const syntaxTargets = [
  ['lib/client.js', value => value],
  ['lib/index.js', value => value.replace(/^export /gm, '')],
  ['src/core.js', value => value.replace(/^export /gm, '')],
  ['src/client-body.js', value => value],
]
for (const [target, transform] of syntaxTargets) {
  try {
    const value = transform(await readFile(join(root, target), 'utf8'))
    new vm.Script(value, { filename: target })
  } catch (error) {
    fail(`${target} failed syntax compilation: ${error.message}`)
  }
}

const source = `${await readFile(join(root, 'src', 'client-body.js'), 'utf8')}\n${await readFile(join(root, 'src', 'core.js'), 'utf8')}`
for (const forbidden of ['ctx.tools', 'product_delegate', 'registerProvider(', 'ctx.subagents.start', 'ctx.subagents.startActivation']) {
  if (source.includes(forbidden)) fail(`forbidden host/tool surface use: ${forbidden}`)
}
if (!source.includes("'conversation.content'")) fail('native conversation factory composition is missing')
if (!source.includes("'conversation.session.header.actions'")) fail('header action registration is missing')
if (!source.includes("'sidebar.footer.action'")) fail('sidebar panel registration is missing')
if (!source.includes('sessions.retain')) fail('retention path is missing') // literal is ctx.sessions.retain in face
if (!source.includes('interrupt') && !source.includes('cancel()')) fail('stop path is missing')
if (!source.includes("'sidebar.right.pane.tab'")) fail('right-sidebar tab body registration is missing')
if (!source.includes('sidebarRightTabs') || !source.includes('keepMounted')) fail('right-sidebar tab type registration is missing')
if (!source.includes('archivedSessionIds') || !source.includes('archiveSession')) fail('archive path is missing')
if (source.includes('rmdir') || source.includes('unlink')) fail('the workbench must never delete files')

for (const file of ['README.md', 'README.zh.md', 'cordis.patch.yml', 'lib/index.js', 'lib/client.js']) {
  try { await access(join(root, file)) } catch (_error) { fail(`missing ${file}`) }
}

if (failures.length > 0) {
  console.error('check failed:')
  for (const message of failures) console.error(` - ${message}`)
  process.exit(1)
}
console.log('check ok: manifest, patch, generated bundle, syntax, and surface boundaries')
