// In the browser, desktop and phone: an Arabic statement uploaded on a case, and a large calling list uploaded over a
// connection that drops, assigned, called and reported on. Needs a build (npm run build). SHOTS=<dir> keeps screenshots.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(import.meta.dirname, '..')
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-pw-lists-'))
const port = await new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port
    s.close(() => resolve(p))
  })
})
const base = `http://127.0.0.1:${port}`
const password = 'BetterwayPlaywright2026!'
const server = spawn(process.execPath, [path.join(ROOT, 'dist', 'server', 'index.mjs')], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port), DATA_DIR: tmpDir, COOKIE_SECURE: 'false', BW_DEFAULT_STAFF_PASSWORD: password, BW_SESSION_SECRET: 'bw-playwright-secret-2026', SCHEDULER_ENABLED: 'false' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
server.stdout.on('data', (d) => (logs += d))
server.stderr.on('data', (d) => (logs += d))
const shot = async (page, name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: false })

let browser
const problems = []
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break
    if (i > 100) throw new Error('The server did not start')
    await new Promise((r) => setTimeout(r, 200))
  }
  const local = chromium.executablePath()
  browser = await chromium.launch({ ...(fs.existsSync(local) ? {} : { executablePath: '/opt/pw-browsers/chromium' }), args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const signIn = async (email, options) => {
    const context = await browser.newContext(options)
    const page = await context.newPage()
    page.on('pageerror', (e) => problems.push(`${email}: ${e.message}`))
    page.on('response', (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`))
    await page.goto(`${base}/login`)
    await page.fill('input[type="email"]', email)
    await page.fill('input[type="password"]', password)
    await page.click('button[type="submit"]')
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 })
    return page
  }
  const noSideScroll = async (page, where) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(over <= 1, `${where} scrolls sideways by ${over}px`)
  }
  const wide = { viewport: { width: 1440, height: 950 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 }
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, isMobile: true, hasTouch: true }

  // ---- the statement
  const owner = await signIn('warda@betterwaymortgages.ae', wide)
  const caseId = await owner.evaluate(async () => {
    const r = await fetch('/api/e/mortgage_cases', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bw-client': 'web', authorization: `Bearer ${localStorage.getItem('bwos_token')}` }, body: JSON.stringify({ client_name: 'Test Client', property_value_aed: 2000000, loan_amount_aed: 1500000, stage: '04_COLLECT_PAPERS' }) })
    return (await r.json()).id
  })
  assert.ok(caseId)
  await owner.goto(`${base}/statement-check?case=${caseId}`)
  await owner.waitForSelector('[data-testid="cto-file"]', { state: 'attached' })
  const lines = ['التاريخ,البيان,دائن,مدين,الرصيد', '01/01/2026,رصيد افتتاحي,,,10000.00']
  let bal = 10000
  for (let m = 1; m <= 6; m++) {
    bal += 25000
    lines.push(`01/0${m}/2026,راتب شركة النور,25000.00,,${bal.toFixed(2)}`)
    bal -= 3000.5
    lines.push(`10/0${m}/2026,سحب نقدي,,3000.50,${bal.toFixed(2)}`)
    if (m === 6) lines.push(`30/06/2026,رسوم,,0.00,${bal.toFixed(2)}`)
  }
  await owner.setInputFiles('[data-testid="cto-file"]', { name: 'كشف حساب.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) })
  await owner.waitForSelector('[data-testid="cto-line-row"]', { timeout: 20000 })
  assert.match(await owner.locator('[data-testid="cto-line-english"]').first().innerText(), /salary/i)
  assert.equal(await owner.locator('[data-testid="cto-line-row"] input[aria-label="Description"]').first().inputValue(), 'راتب شركة النور')
  assert.match(await owner.locator('[data-testid="cto-combined"]').innerText(), /25,000\.00/, 'the monthly average is shown')
  await shot(owner, 'statement-desktop-top')
  await owner.locator('[data-testid="cto-line-row"]').first().scrollIntoViewIfNeeded()
  await shot(owner, 'statement-desktop-lines')
  await owner.getByText('Text as uploaded').click()
  await owner.waitForSelector('[data-testid="cto-document-text"] pre')
  assert.match(await owner.locator('[data-testid="cto-document-text"]').innerText(), /راتب شركة النور/)

  // ---- a large calling list, over a connection that drops twice
  await owner.goto(`${base}/calling-lists`)
  let dropped = 0
  await owner.route('**/api/v1/uploads/*/chunks/*', (route) => (dropped < 2 ? (dropped++, route.abort('connectionreset')) : route.continue()))
  const pad = 'x'.repeat(120)
  const ROWS = 80_000
  const list = ['Tower,Owner Name,Mobile,Notes', ...Array.from({ length: ROWS }, (_, i) => `Tower ${i % 40},Owner ${i},05${String(10000000 + i * 7).padStart(8, '0')},${pad}`)].join('\n')
  assert.ok(list.length > 8 * 1024 * 1024, 'more than one piece')
  await owner.setInputFiles('[data-testid="calling-file"]', { name: 'Big owners list.csv', mimeType: 'text/csv', buffer: Buffer.from(list) })
  await owner.waitForSelector('[data-testid="calling-assign"]', { timeout: 90000 })
  assert.equal(dropped, 2)
  await owner.waitForSelector('[data-testid="calling-rows"] tbody tr')
  assert.match(await owner.locator('[data-testid="calling-list"]').innerText(), /80,000/)
  await owner.waitForTimeout(400)
  await shot(owner, 'list-desktop')
  assert.equal(await owner.locator('[data-testid="notification-popup"]').count(), 0, 'no pop-up over the page that is already open')
  // 25 numbers to one adviser
  const people = await owner.evaluate(async () => (await (await fetch('/api/admin/users', { headers: { 'x-bw-client': 'web', authorization: `Bearer ${localStorage.getItem('bwos_token')}` } })).json()))
  const adviserRow = people.users.find((p) => /advisor/i.test(`${p.designation} ${p.name}`))
  const adviserName = adviserRow.name
  await owner.locator('[data-testid="calling-assign"] button[aria-pressed]').filter({ hasText: new RegExp(adviserName) }).first().click()
  await owner.getByLabel('Numbers for each person').fill('25')
  await owner.locator('[data-testid="calling-dncr"]').check()
  await owner.getByRole('button', { name: 'Assign 25 numbers' }).click()
  await owner.waitForSelector('[data-testid="calling-people"] tbody tr')
  const caller = (await owner.locator('[data-testid="calling-people"] tbody tr td').first().innerText()).trim()
  await owner.locator('[data-testid="calling-people"]').scrollIntoViewIfNeeded()
  await owner.waitForTimeout(400)
  await shot(owner, 'list-desktop-assigned')

  // ---- the caller, on a phone
  assert.equal(caller, adviserName)
  const email = adviserRow.email
  const adviser = await signIn(email, phone)
  const listId = new URL(owner.url()).searchParams.get('list')
  await adviser.goto(`${base}/cold-calling?listId=${listId}`)
  await adviser.waitForSelector('[data-testid="cold-call-list-banner"]')
  // A pop-up about the new numbers may be on top: read it, as a person would.
  const popup = adviser.locator('[data-testid="notification-popup-read"]')
  await adviser.addLocatorHandler(popup, () => popup.click())
  await adviser.getByRole('button', { name: 'Report', exact: true }).first().click()
  await adviser.waitForSelector('[data-testid="call-report"]')
  await adviser.getByRole('button', { name: 'Interested', exact: true }).click()
  await adviser.getByLabel('What was said').fill('Wants a second viewing')
  await shot(adviser, 'report-phone')
  await noSideScroll(adviser, 'the report on a phone')
  await adviser.getByRole('button', { name: 'Save and next number' }).click()
  await adviser.waitForFunction(() => /called 0 times/.test(document.body.innerText))
  await adviser.goto(`${base}/calling-lists`)
  await adviser.waitForTimeout(800)
  assert.equal(await adviser.locator('[data-testid="calling-lists-page"]').count(), 0, 'an adviser has no Calling Lists page')

  // ---- the manager sees the report, on a phone too
  await owner.reload()
  await owner.waitForSelector('[data-testid="calling-rows"] tbody tr')
  await owner.getByLabel('Result').selectOption('reported')
  await owner.getByText('Wants a second viewing').waitFor()
  await owner.setViewportSize({ width: 390, height: 844 })
  await owner.waitForTimeout(500)
  await noSideScroll(owner, 'the list on a phone')
  await shot(owner, 'list-phone')
  await owner.goto(`${base}/statement-check?case=${caseId}`)
  await owner.waitForSelector('[data-testid="cto-line-row"]')
  await noSideScroll(owner, 'the statement on a phone')
  await shot(owner, 'statement-phone')

  assert.deepEqual(problems, [], 'no page errors and no server errors')
  console.log('statements-and-lists-playwright: OK')
} catch (err) {
  console.error(logs.slice(-3000))
  if (problems.length) console.error(problems)
  throw err
} finally {
  await browser?.close()
  server.kill('SIGTERM')
  await new Promise((r) => setTimeout(r, 300))
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
