import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { chromium } from 'playwright'
import { open, settle } from './offline.mjs'

// Fail once at startup if Chromium is missing, rather than failing every case.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
after(() => browser.close())

const alpha = 'alpha-6abf123456'
const beta = 'beta-d6a2dd03ff'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })
const pane = (page, label) => page.locator(`.dsh-wb-pane[aria-label^="${label}"]`)
const row = (page, id) => page.locator(`.dsh-wb-dock-row[data-session-id="${id}"]`)
const stop = scope => scope.locator('button[title^="停止"]')
const close = scope => scope.locator('button[title^="从工作台移除"]')
const draft = scope => scope.locator('textarea')
const calls = (page, kind) => page.evaluate(kind => window.qa.calls.filter(call => call.kind === kind), kind)
const ids = async (page, kind) => (await calls(page, kind)).map(call => call.id)

function check(title, options, exercise) {
  test(title, async t => {
    const page = await open(t, browser, options)
    await exercise(page, pane(page, 'review'), pane(page, 'docs'))
  })
}

async function archive(scope) {
  await button(scope, '归档').click()
  await button(scope, '确认归档').click()
}

async function setRunning(page, value) {
  await page.evaluate(([id, running]) => window.qa.running(id, running), [alpha, value])
  await settle(page)
}

// A locator click auto-scrolls its target, which can hide clipping and overlay bugs.
function center(locator) {
  return locator.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const x = Math.round(rect.left + rect.width / 2)
    const y = Math.round(rect.top + rect.height / 2)
    const hit = document.elementFromPoint(x, y)
    return { x, y, width: rect.width, reachable: el.contains(hit), top: hit?.className }
  })
}

async function wheel(page, scroller, delta) {
  const element = await scroller.elementHandle()
  const before = await element.evaluate(el => el.scrollTop)
  await page.mouse.wheel(0, delta)
  // The wheel API returns before Chromium has applied the scroll.
  await page.waitForFunction(([el, start]) => el.scrollTop !== start, [element, before])
  await settle(page)
}

for (const factory of ['fallback', 'native']) {
  check(factory + '-drafts-retain-release', { factory }, async (page, a, b) => {
    assert.deepEqual(await ids(page, 'retain'), [alpha, beta])
    assert.deepEqual((await calls(page, 'retain')).map(c => c.options.source), ['agentWorkbench', 'agentWorkbench'])
    if (factory === 'native') {
      const names = await page.locator('[data-native]').evaluateAll(nodes => nodes.map(el => el.dataset.native))
      assert.deepEqual(names, [alpha, beta])
    }
    await draft(a).fill('A 的草稿')
    await draft(b).fill('B 的草稿\n保持两行。')
    await page.evaluate(() => window.qa.refresh())
    await button(page, '单栏').click()
    assert.equal(await a.isVisible(), false)
    assert.equal(await b.isVisible(), true)
    await page.locator('.dsh-wb-tab').first().click()
    assert.equal(await a.isVisible(), true)
    assert.equal(await b.isVisible(), false)
    assert.equal(await draft(a).inputValue(), 'A 的草稿')
    await button(page, '双栏').click()
    assert.equal(await b.isVisible(), true)
    assert.deepEqual(await ids(page, 'release'), [])
    await close(a).click()
    assert.deepEqual(await ids(page, 'release'), [alpha])
    assert.equal(await draft(b).inputValue(), 'B 的草稿\n保持两行。')
    await page.locator('.dsh-wb-row').first().click()
    assert.deepEqual(await ids(page, 'retain'), [alpha, beta, alpha])
    assert.equal(await draft(b).inputValue(), 'B 的草稿\n保持两行。')
    await page.evaluate(() => window.qa.unmount())
    assert.deepEqual(await ids(page, 'release'), [alpha, beta, alpha])
  })
}

check('restore-order-after-reload', {}, async (page, a, b) => {
  await close(a).click()
  await page.locator('.dsh-wb-row').first().click()
  await button(page, '单栏').click()
  await settle(page)
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('dsh.agent-workbench.v1')))
  assert.deepEqual(before.byParent['parent-01'].openIds, [beta, alpha])
  await page.reload()
  await draft(a).waitFor()
  assert.equal(await b.isVisible(), false)
  assert.deepEqual(await ids(page, 'retain'), [beta, alpha])
  await page.locator('.dsh-wb-select').selectOption('other')
  await page.locator('.dsh-wb-empty').waitFor()
  assert.deepEqual(await ids(page, 'release'), [beta, alpha])
  await page.locator('.dsh-wb-select').selectOption('parent-01')
  await draft(a).waitFor()
  assert.deepEqual(await ids(page, 'retain'), [beta, alpha, beta, alpha])
  assert.equal(await b.isVisible(), false)
})

check('fallback-keyboard-queue-steer', { factory: 'null' }, async (page, a, b) => {
  assert.match(await b.innerText(), /1 个文件/)
  await draft(a).fill('  测试一  ')
  await draft(a).press('Enter')
  assert.deepEqual(await ids(page, 'prompt'), [])
  await draft(a).press('Control+Enter')
  await settle(page)
  assert.equal(await draft(a).inputValue(), '')
  await draft(b).fill('测试二\n下一行')
  await b.locator('select').selectOption('steer')
  await button(b, '发送').click()
  assert.deepEqual(await calls(page, 'prompt'), [
    { kind: 'prompt', id: alpha, content: [{ type: 'text', text: '测试一' }], mode: 'queue' },
    { kind: 'prompt', id: beta, content: [{ type: 'text', text: '测试二\n下一行' }], mode: 'steer' },
  ])
  assert.match(await b.innerText(), /测试二\n下一行/)
  assert.equal(await draft(b).inputValue(), '')
  await page.locator('.dsh-wb-row').filter({ hasText: '单次报告' }).click()
  const read = pane(page, 'snapshot')
  await read.locator('.dsh-wb-readonly').waitFor()
  assert.equal(await draft(read).count(), 0)
  assert.equal(await draft(a).isVisible(), true)
})

check('fallback-factory-throw', { factory: 'throw' }, async (page, a, b) => {
  assert.equal(await draft(a).isVisible(), true)
  assert.equal(await draft(b).isVisible(), true)
  assert.equal((await calls(page, 'caught')).length, 2)
  await draft(a).fill('确认降级后可发送。')
  await button(a, '发送').click()
  assert.deepEqual(await ids(page, 'prompt'), [alpha])
})

check('fallback-missing-history', { factory: 'absent', noSource: true }, async (page, a, b) => {
  assert.match(await a.innerText(), /尚无消息/)
  await draft(a).fill('无历史仍可编辑。')
  assert.equal(await button(a, '发送').isEnabled(), true)
  assert.equal(await draft(b).inputValue(), '')
})

for (const prompt of ['error', 'reject', 'refuse']) {
  check('failed-prompt-' + prompt, { prompt }, async (page, a) => {
    const msg = '不要丢失这个草稿。'
    await draft(a).fill(msg)
    await button(a, '发送').click()
    assert.ok((await a.getByRole('alert').innerText()).length > 0)
    assert.equal(await draft(a).inputValue(), msg)
    await page.evaluate(() => { window.qa.options.prompt = 'ok' })
    await button(a, '发送').click()
    await settle(page)
    assert.equal(await draft(a).inputValue(), '')
    assert.deepEqual(await ids(page, 'prompt'), [alpha, alpha])
  })
}

check('pending-prompt-disabled', { prompt: 'delay' }, async (page, a) => {
  await draft(a).fill('只发一次。')
  await button(a, '发送').click()
  assert.equal(await draft(a).isDisabled(), true)
  assert.equal(await a.locator('select').isDisabled(), true)
  assert.equal(await a.locator('[type=submit]').isDisabled(), true)
  await page.evaluate(id => window.qa.resolve('prompt', id), alpha)
  await settle(page)
  assert.equal(await draft(a).inputValue(), '')
  assert.equal(await draft(a).isDisabled(), false)
  assert.deepEqual(await ids(page, 'prompt'), [alpha])
})

check('fallback-approval-click', {}, async (page, a) => {
  await page.evaluate(id => window.qa.approval(id), alpha)
  await button(a, '允许一次').click()
  assert.deepEqual(await calls(page, 'answer'), [{ kind: 'answer', id: alpha, outcome: 'allowed-once' }])
  await page.evaluate(id => window.qa.approval(id), alpha)
  await button(a, '拒绝').click()
  assert.equal((await calls(page, 'answer')).at(-1).outcome, 'rejected')
  await page.evaluate(id => window.qa.approval(id, false), alpha)
  assert.equal(await button(a, '允许一次').isDisabled(), true)
  assert.equal(await button(a, '拒绝').isDisabled(), true)
})

check('fallback-scroll-preserves-backreading', { history: true }, async (page, a) => {
  const scroll = a.locator('.dsh-wb-scroll')
  await scroll.hover()
  await wheel(page, scroll, -500)
  const before = await scroll.evaluate(el => el.scrollTop)
  await page.evaluate(id => window.qa.append(id, '收到新消息'), alpha)
  await a.getByText('收到新消息').waitFor({ state: 'attached' })
  await settle(page)
  assert.equal(await scroll.evaluate(el => el.scrollTop), before)
})

check('stop-two-phase', {}, async (page, a) => {
  await stop(a).click()
  assert.match(await a.innerText(), /停止已请求 · 仍在运行/)
  assert.equal(await stop(a).isDisabled(), true)
  await setRunning(page, false)
  assert.match(await a.innerText(), /已实际结束/)
  await setRunning(page, true)
  assert.equal(await stop(a).isEnabled(), true)
  assert.doesNotMatch(await a.innerText(), /已实际结束|停止已请求/)
})

for (const view of ['main', 'dock']) {
  check(view + '-late-cancel', { view, cancel: 'delay' }, async (page, a) => {
    const target = view === 'main' ? a : row(page, alpha)
    await stop(target).click()
    assert.match(await target.innerText(), /正在请求停止/)
    await setRunning(page, false)
    await setRunning(page, true)
    await page.evaluate(id => window.qa.resolve('cancel', id), alpha)
    await settle(page)
    assert.equal(await stop(target).isEnabled(), true)
    assert.doesNotMatch(await target.innerText(), /停止已请求|停止失败/)
    await page.evaluate(() => { window.qa.options.cancel = 'refuse' })
    await stop(target).click()
    assert.match(await target.innerText(), /停止失败/)
    assert.equal(await stop(target).isEnabled(), true)
    assert.deepEqual(await ids(page, 'cancel'), [alpha, alpha])
  })
}

check('navigate-pane-sidebar', {}, async (page, a) => {
  await a.locator('button[title="在主对话区打开"]').click()
  await a.locator('button[title="在右侧栏打开"]').click()
  await button(page, '侧栏打开').click()
  await button(page, '返回主聊天').click()
  assert.equal((await calls(page, 'open'))[0].address.childSessionId, alpha)
  assert.equal((await calls(page, 'resource'))[0].url,
    'dsh-resource://subagentchat/session/' + alpha + '?parent=parent-01&mode=continuable')
  assert.deepEqual(await ids(page, 'tab'), ['agent-workbench'])
  assert.deepEqual(await ids(page, 'panel'), [null, null])
})

check('dock-only-compact', { view: 'dock', width: 280, height: 500 }, async page => {
  assert.deepEqual(await ids(page, 'retain'), [])
  assert.equal(await button(row(page, 'external-77'), '打开').isDisabled(), true)
  await button(row(page, alpha), '打开').click()
  assert.equal((await calls(page, 'resource'))[0].options.kind, 'subagentchat')
  await button(row(page, alpha), '停止').click()
  assert.deepEqual(await ids(page, 'using'), [alpha])
  assert.match(await row(page, alpha).innerText(), /停止已请求/)
  await button(row(page, alpha), '刷新').click()
  assert.equal((await ids(page, 'refresh')).at(-1), alpha)
  await button(page, '整页').click()
  assert.deepEqual(await ids(page, 'panel'), ['dsh-agent-workbench'])
  assert.deepEqual(await ids(page, 'retain'), [])
})

check('dock-legacy-bounded-retain', { view: 'dock', retainOnly: true, width: 320, height: 520 }, async page => {
  await button(row(page, alpha), '停止').click()
  assert.deepEqual(await ids(page, 'retain'), [alpha])
  assert.deepEqual(await ids(page, 'release'), [alpha])
})

check('workspace-archive-confirm-restore', { view: 'both', width: 1600, height: 840 }, async (page, a, b) => {
  const dockA = row(page, alpha)
  await draft(b).fill('保留未发送内容。')
  await button(dockA, '归档').click()
  assert.match(await dockA.innerText(), /正在运行/)
  assert.deepEqual(await ids(page, 'archive'), [])
  await button(dockA, '取消').click()
  assert.deepEqual(await ids(page, 'archive'), [])
  await archive(dockA)
  await page.locator('.dsh-wb-archived-row').waitFor()
  assert.equal(await a.count(), 0)
  assert.equal(await draft(b).inputValue(), '保留未发送内容。')
  assert.deepEqual(await calls(page, 'archive'), [{ kind: 'archive', id: alpha, options: { stopActivity: true } }])
  assert.deepEqual(await ids(page, 'release'), [alpha])
  await button(page.locator('.dsh-wb-archived-row'), '恢复').click()
  assert.equal(await dockA.getAttribute('data-archived'), 'false')
  assert.deepEqual(await ids(page, 'unarchive'), [alpha])
  await archive(row(page, beta))
  assert.equal((await calls(page, 'archive')).at(-1).options.stopActivity, false)
  await button(row(page, beta), '恢复').click()
  assert.deepEqual(await ids(page, 'unarchive'), [alpha, beta])
})

for (const mode of ['local', 'readonly']) {
  const options = { view: 'both', archive: mode, width: 1440, height: 810 }
  check(mode + '-archive-persistence', options, async (page, a) => {
    await archive(row(page, alpha))
    assert.match(await page.locator('.dsh-wb-dock-toast').innerText(), /仅在本机工作台隐藏/)
    assert.deepEqual(await ids(page, 'release'), [alpha])
    assert.deepEqual(await ids(page, 'cancel'), [])
    await page.reload()
    await page.locator('.dsh-wb-archived-row').waitFor()
    assert.deepEqual(await ids(page, 'retain'), [beta])
    assert.equal(await a.count(), 0)
    await button(page.locator('.dsh-wb-archived-row'), '恢复').click()
    await page.locator('.dsh-wb-row').filter({ hasText: '归档状态' }).click()
    await draft(a).waitFor()
    assert.equal(await stop(a).isEnabled(), true)
    assert.deepEqual(await ids(page, 'retain'), [beta, alpha])
    assert.equal(await page.evaluate(() => localStorage.getItem('dsh.agent-workbench.archived.v1')), '[]')
  })
}

const refusal = { view: 'both', archive: 'error', width: 1440, height: 810 }
check('workspace-archive-refusal', refusal, async (page, a) => {
  await archive(row(page, alpha))
  assert.equal(await row(page, alpha).getAttribute('data-archived'), 'false')
  assert.match(await page.locator('.dsh-wb-dock-toast').innerText(), /未被宿主接受/)
  assert.equal(await a.isVisible(), true)
  assert.deepEqual(await ids(page, 'release'), [])
})

check('toast-does-not-block-send', {}, async (page, a, b) => {
  await draft(b).fill('能否发送？')
  await page.locator('.dsh-wb-row[data-external="true"]').click()
  await page.getByRole('alert').waitFor()
  const send = await center(button(b, '发送'))
  assert.ok(send.reachable, JSON.stringify(send))
  await page.mouse.click(send.x, send.y)
  assert.deepEqual(await ids(page, 'prompt'), [beta])
})

check('new-output-after-reveal', { history: true }, async (page, a, b) => {
  await button(page, '单栏').click()
  assert.equal(await b.isVisible(), false)
  await page.evaluate(id => window.qa.append(id, '最新一条'), beta)
  await b.getByText('最新一条').waitFor({ state: 'attached' })
  await page.locator('.dsh-wb-tab').last().click()
  await settle(page)
  assert.equal(await b.isVisible(), true)
  const gap = await b.locator('.dsh-wb-scroll').evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)
  assert.ok(gap < 2, 'Remaining distance to bottom: ' + gap)
})

check('late-approval-visible', { history: true }, async (page, a) => {
  await page.evaluate(id => window.qa.approval(id), alpha)
  const allow = button(a, '允许一次')
  await allow.waitFor()
  await settle(page)
  const point = await center(allow)
  assert.ok(point.reachable, JSON.stringify(point))
})

for (const [width, height] of [[1024, 640], [900, 700], [720, 580], [390, 780], [320, 540], [680, 390]]) {
  check(`resize-and-send-${width}x${height}`, {}, async (page, a, b) => {
    const message = '缩窗后仍能点击发送。'
    const send = button(b, '发送')
    await draft(b).fill(message)
    await page.setViewportSize({ width, height })
    await settle(page)
    if (!(await center(send)).reachable) {
      // Wheel over the gutter, not a child transcript. Never scroll the target into view by API.
      const grid = page.locator('.dsh-wb-panes')
      const top = await grid.evaluate(el => el.getBoundingClientRect().top)
      await page.mouse.move(width - 5, top + 30)
      await wheel(page, grid, 720)
    }
    const point = await center(send)
    const editor = await center(draft(b))
    assert.ok(point.reachable, 'Unreachable send button: ' + JSON.stringify(point))
    assert.ok(editor.reachable && editor.width > 72, 'Inaccessible draft: ' + JSON.stringify(editor))
    await page.mouse.click(point.x, point.y)
    assert.deepEqual(await calls(page, 'prompt'), [
      { kind: 'prompt', id: beta, content: [{ type: 'text', text: message }], mode: 'queue' },
    ])
  })
}
