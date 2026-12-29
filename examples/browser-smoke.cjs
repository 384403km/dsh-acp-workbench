// Optional browser checks, separate from each example's npm test.
// Build all six apps first (npm ci && npm run build in each project).
// From the repository root: npm ci && npx playwright install chromium --only-shell
// Then: npm run test:examples
// Set CHROMIUM_PATH to use an existing Chromium executable instead.
const { before, after, test } = require('node:test')
const assert = require('node:assert/strict')
const { resolve, sep } = require('node:path')
const { chromium } = require('playwright')

let browser
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) })
after(async () => { await browser?.close() })

function check(project, exercise) {
  test(project, async t => {
    const page = await browser.newPage({ viewport: { width: 1366, height: 860 } })
    t.after(() => page.close())
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const dist = resolve(__dirname, project, 'dist')
    // Serve each build in isolation without a dev server or network access.
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const file = resolve(dist, url.pathname.slice(1) || 'index.html')
      if (url.origin !== 'http://localhost' || !file.startsWith(dist + sep)) return route.abort()
      return route.fulfill({ path: file })
    })
    // Pin the animation clock so down/up and restart can land between two ticks.
    const time = Date.UTC(2026, 0, 1)
    await page.clock.install({ time })
    await page.clock.pauseAt(time + 20000)
    await page.goto('http://localhost/')
    await page.locator('canvas').first().waitFor({ state: 'attached', timeout: 5000 })
    await page.clock.runFor(100)
    await exercise(page, key => page.keyboard.press(key), ms => page.clock.runFor(ms))
    assert.deepEqual(errors, [])
  })
}

check('echo/a-dsh-native', async (page, key, advance) => {
  const state = () => page.evaluate(() => window.__ECHO_DEBUG__.getState())
  const title = await state()
  await key('Space')
  await advance(1400)
  const start = await state()
  assert.equal(start.screen, 'play')
  assert.deepEqual(start.player, title.player) // Starting with Space must not spend the dash.
  await key('Space')
  await advance(160)
  assert.ok((await state()).player.x > start.player.x)
  await key('Shift')
  await key('r')
  await advance(100)
  assert.deepEqual((await state()).player, start.player)
})

check('echo/b-dsh-acp', async (page, key, advance) => {
  const count = () => page.evaluate(() => window.__ECHO_DEBUG__.engine.debug().echoCount)
  await key('Space')
  await advance(160)
  await key('Space')
  await key('r')
  await advance(160)
  assert.equal(await count(), 0)
  await key('Space')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await advance(160)
  assert.equal(await count(), 0)
  await key('Space')
  await advance(160)
  assert.equal(await count(), 1)
})

check('echo/c-codex-native', async (page, key, advance) => {
  await key('Enter')
  await key('Space')
  await key('e')
  await advance(200)
  await key('ArrowDown')
  await key('Space')
  await advance(200)
  assert.equal(await page.locator('.gate-label').textContent(), '门已开启')
  await key('r')
  assert.equal(await page.locator('.gate-label').textContent(), '门锁定')
})

check('echo/d-codex-acp', async (page, key, advance) => {
  await key('Enter')
  await key('e')
  await key('ArrowUp')
  await advance(180)
  await key('e')
  await advance(250)
  assert.equal(await page.getByTestId('phase').textContent(), '回声驻留')
  await key('r')
  assert.equal(await page.getByTestId('phase').textContent(), '待录制')
})

check('lumina/codex-native', async (page, key) => {
  const angle = page.getByRole('slider', { name: '旋转角度' })
  const initial = await angle.inputValue()
  await angle.press('ArrowLeft')
  assert.notEqual(await angle.inputValue(), initial)
  await key('Control+z')
  assert.equal(await angle.inputValue(), initial)
})

check('lumina/codex-acp', async (page, key, advance) => {
  const board = await page.locator('.experiment-canvas').boundingBox()
  const scale = Math.min(board.width / 1000, board.height / 660)
  const x = board.x + board.width / 2
  const y = board.y + board.height / 2 - 50 * scale
  const segments = page.locator('.trace-note span').nth(1)
  const beforeDrag = await segments.textContent()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 120 * scale) // Move the prism clear of the beam.
  await advance(25)
  await page.mouse.up()
  await advance(50)
  assert.notEqual(await segments.textContent(), beforeDrag)
  await key('Control+z')
  await advance(32)
  assert.equal(await segments.textContent(), beforeDrag)

  const angle = page.locator('.insp-grid3 input').last()
  await key('Shift+BracketRight')
  assert.equal(await angle.inputValue(), '15')
  await key('Control+z')
  assert.equal(await angle.inputValue(), '0')
  const size = page.getByRole('slider', { name: '棱镜边长' })
  const initial = await size.inputValue()
  await size.press('ArrowLeft')
  assert.notEqual(await size.inputValue(), initial)
  await key('Control+z')
  assert.equal(await size.inputValue(), initial)

  const settings = page.getByRole('button', { name: '追迹设置' })
  await settings.click()
  await page.locator('.settings-popover input').first().press('ArrowLeft')
  await key('Escape')
  assert.equal(await settings.getAttribute('aria-expanded'), 'false')
})
