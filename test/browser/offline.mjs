// Serve only the shipped plugin and an in-memory React host. No HTTP server or DSH.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'

const origin = 'http://workbench.test'
const html = `<!doctype html>
<html lang="zh"><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    html, body, #app { width: 100%; height: 100%; margin: 0; }
    body { background: #15171c; color-scheme: dark; }
    #app { display: grid; grid-template-rows: minmax(0, 1fr); }
    #main, #dock { min-width: 0; min-height: 0; position: relative; overflow: hidden; }
  </style>
</head><body>
  <div id="app"></div>
  <script>window.__ModuleLoader__ = { load(value) { window.definition = value } }</script>
  <script src="/client.js"></script>
  <script src="/fixture.js"></script>
</body></html>`

const script = 'text/javascript; charset=utf-8'
const fixture = buildSync({
  entryPoints: [fileURLToPath(new URL('./fixture.js', import.meta.url))],
  bundle: true, write: false, format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
}).outputFiles[0].text
const assets = new Map([
  ['/', { contentType: 'text/html; charset=utf-8', body: html }],
  ['/client.js', { contentType: script, body: readFileSync(new URL('../../lib/client.js', import.meta.url)) }],
  ['/fixture.js', { contentType: script, body: fixture }],
])

// Wait for React effects and the next layout/ResizeObserver pass, not a fixed delay.
export function settle(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

export async function open(t, browser, { width = 1366, height = 768, ...options }) {
  const context = await browser.newContext({
    viewport: { width, height }, offline: true, serviceWorkers: 'block',
  })
  const errors = []
  t.after(async () => {
    await context.close()
    assert.deepEqual(errors, [])
  })
  context.on('weberror', event => errors.push(event.error().message))
  context.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await context.route('**/*', route => {
    const request = route.request()
    const url = new URL(request.url())
    const asset = assets.get(url.pathname)
    if (request.method() === 'GET' && url.origin === origin && asset) return route.fulfill(asset)
    errors.push('Unexpected request: ' + url)
    return route.abort()
  })
  await context.routeWebSocket('**/*', socket => {
    errors.push('Unexpected socket: ' + socket.url())
    return socket.close()
  })

  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  await page.goto(origin + '/?' + new URLSearchParams(options))
  const ready = options.view === 'dock' ? '.dsh-wb-dock-row' : '.dsh-wb-pane textarea'
  await page.locator(ready).first().waitFor()
  await settle(page)
  return page
}
