import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(import.meta.dirname, '..')
const SERVER_ENTRY = path.join(ROOT, 'dist', 'server', 'index.mjs')
const WEB_INDEX = path.join(ROOT, 'dist', 'web', 'index.html')

const FORBIDDEN_TEXT_PATTERNS = [
  /\bswk\b/i,
  /al\s*saqr/i,
  /\b51517\b/,
  /\bejari\b/i,
  /\bform\s+a\b/i,
  /\btrakheesi\b/i,
]

function resolveBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean)
  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) return cand
  }
  const pwPath = chromium.executablePath()
  if (pwPath && fs.existsSync(pwPath)) return pwPath
  return undefined
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

async function waitForHealth(baseUrl, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`)
      if (res.ok) return
    } catch {
      /* retry */
    }
    await new Promise(r => setTimeout(r, 250))
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`)
}

function assertNoForbiddenText(text, screenName) {
  for (const re of FORBIDDEN_TEXT_PATTERNS) {
    assert.equal(re.test(text), false, `Forbidden text matching ${re} found on ${screenName}`)
  }
}

assert.ok(fs.existsSync(SERVER_ENTRY), `Missing built server bundle at ${SERVER_ENTRY}. Run npm.cmd run build first.`)
assert.ok(fs.existsSync(WEB_INDEX), `Missing built frontend bundle at ${WEB_INDEX}. Run npm.cmd run build first.`)

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-pw-'))
const port = await getFreePort()
const baseUrl = `http://127.0.0.1:${port}`
const staffPassword = 'BetterwayPlaywright2026!'

const serverProc = spawn(process.execPath, [SERVER_ENTRY], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(port),
    DATA_DIR: tmpDir,
    COOKIE_SECURE: 'false',
    BW_DEFAULT_STAFF_PASSWORD: staffPassword,
    BW_SESSION_SECRET: 'bw-playwright-secret-2026',
    SCHEDULER_ENABLED: 'false',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})

let serverLogs = ''
serverProc.stdout?.on('data', d => { serverLogs += d.toString() })
serverProc.stderr?.on('data', d => { serverLogs += d.toString() })

let browser
let page
const consoleErrors = []
const pageErrors = []
const server500s = []
const failedUrls = []
try {
  await waitForHealth(baseUrl)
  const healthRes = await fetch(`${baseUrl}/api/health`)
  const healthJson = await healthRes.json()
  assert.equal(healthJson?.v1BaseModel?.version, '1.0.0', '/api/health must expose v1BaseModel.version = 1.0.0')
  assert.equal(healthJson?.v1BaseModel?.tag, 'v1.0.0-base-model', '/api/health must expose v1BaseModel.tag')
  assert.equal(healthJson?.v1BaseModel?.branch, 'base/v1-locked', '/api/health must expose v1BaseModel.branch')
  assert.equal(healthJson?.v1BaseModel?.commit, '5d99a44', '/api/health must expose v1BaseModel.commit')

  const executablePath = resolveBrowserExecutable()
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()

  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', err => {
    pageErrors.push(err.message)
  })
  page.on('response', res => {
    if (res.url().startsWith(baseUrl) && res.status() >= 400) failedUrls.push(`${res.status()} ${res.url()}`)
    if (res.status() >= 500) server500s.push(`${res.status()} ${res.url()}`)
  })

  // 1. Verify /login renders Betterway DIFC brand + official logo SVG
  await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
  await page.waitForSelector('input[type="email"]', { timeout: 10000 })
  const loginBody = await page.locator('body').innerText()
  assert.ok(loginBody.includes('Betterway'), 'Login page must display Betterway branding')
  assertNoForbiddenText(loginBody, '/login')

  const logoImgCount = await page.locator('img[src*="betterway-logo-horizontal"], img[src*="betterway-icon"]').count()
  assert.ok(logoImgCount > 0, 'Login page must render official Betterway logo asset')

  const gwsSsoBtn = page.locator('[data-testid="google-workspace-sso-btn"]')
  assert.ok(await gwsSsoBtn.isVisible(), 'Login page must render Continue with Google Workspace button')

  // 2. Sign in as Co-Owner (warda@betterwaymortgages.ae) -> lands on /owner
  await page.fill('input[type="email"]', 'warda@betterwaymortgages.ae')
  await page.fill('input[type="password"]', staffPassword)
  await page.click('button[type="submit"]')
  await page.waitForURL(url => url.pathname === '/owner' || url.pathname === '/home', { timeout: 15000 })
  await page.waitForLoadState('networkidle')
  assert.equal(new URL(page.url()).pathname, '/owner', 'Co-Owner login must land on /owner')

  await page.waitForSelector('[data-testid="owner-home"]', { timeout: 10000 })
  const ownerText = await page.locator('body').innerText()
  assert.ok(ownerText.includes('Decisions') || ownerText.includes('all caught up'), '/owner must render Owner Decisions')
  assert.ok(ownerText.includes('Today') || ownerText.includes('Staff'), '/owner must render Today KPIs')
  assertNoForbiddenText(ownerText, '/owner')

  // 2b. Sidebar runs My Day, the mortgage pipeline step by step, then the company; folders expand/collapse cleanly
  const sidebar = 'aside[aria-label="Primary Workspace Sidebar"]'
  const folderIds = await page.locator(`${sidebar} button[data-folder-id]`).evaluateAll(
    els => els.map(el => el.getAttribute('data-folder-id')),
  )
  assert.deepEqual(
    folderIds,
    ['my_day', 'pipeline', 'operations', 'hr', 'accounts', 'tools', 'settings'],
    `Sidebar folders must follow the working order, got: ${JSON.stringify(folderIds)}`,
  )
  assert.equal(
    await page.locator(`${sidebar} button[data-folder-id="pipeline"]`).getAttribute('aria-expanded'),
    'true',
    'The pipeline folder starts open',
  )
  const pipelineLinks = await page
    .locator(`${sidebar} a[href]`)
    .evaluateAll(els => els.map(el => el.getAttribute('href')))
  for (const step of ['/pipeline', '/cold-calling', '/crm', '/mortgage-desk', '/statement-check', '/coordinator', '/e/fol_records', '/commissions']) {
    assert.ok(pipelineLinks.includes(step), `Pipeline folder must link ${step}`)
  }
  assert.ok(
    pipelineLinks.indexOf('/cold-calling') < pipelineLinks.indexOf('/mortgage-desk') &&
      pipelineLinks.indexOf('/mortgage-desk') < pipelineLinks.indexOf('/statement-check') &&
      pipelineLinks.indexOf('/statement-check') < pipelineLinks.indexOf('/coordinator') &&
      pipelineLinks.indexOf('/coordinator') < pipelineLinks.indexOf('/e/fol_records') &&
      pipelineLinks.indexOf('/e/fol_records') < pipelineLinks.indexOf('/commissions'),
    `Pipeline desks must run in step order, got: ${JSON.stringify(pipelineLinks)}`,
  )
  const hrFolderBtn = page.locator(`${sidebar} button[data-folder-id="hr"]`)
  assert.equal(await hrFolderBtn.getAttribute('aria-expanded'), 'false', 'Inactive HR folder must start collapsed by default')
  await hrFolderBtn.click()
  await page.waitForFunction(
    sel => document.querySelector(`${sel} button[data-folder-id="hr"]`)?.getAttribute('aria-expanded') === 'true',
    sidebar,
    { timeout: 5000 },
  )
  assert.ok(await page.locator(`${sidebar} a[href="/team"]`).isVisible(), 'Expanding HR must reveal Team & HR 360°')
  await hrFolderBtn.click()
  await page.waitForFunction(
    sel => document.querySelector(`${sel} button[data-folder-id="hr"]`)?.getAttribute('aria-expanded') === 'false',
    sidebar,
    { timeout: 5000 },
  )
  const expandAllBtn = page.locator(`${sidebar} button:has-text("Expand all")`)
  if (await expandAllBtn.isVisible()) await expandAllBtn.click()
  await page.waitForTimeout(250)
  const allSidebarLinks = await page.locator(`${sidebar} a[href]`).evaluateAll(els => els.map(el => el.getAttribute('href')))
  const repeated = allSidebarLinks.filter((href, i) => allSidebarLinks.indexOf(href) !== i)
  assert.deepEqual(repeated, [], `Every page must appear once in the sidebar, repeated: ${JSON.stringify(repeated)}`)

  // 3. Navigate to /home + verify Dark Mode (#070e1a) & Arabic RTL toggle
  await page.goto(`${baseUrl}/home`, { waitUntil: 'networkidle' })
  const homeText = await page.locator('body').innerText()
  for (const folder of ['Mortgage Pipeline', 'Company Operations', 'HR & Team', 'Accounts & Compliance', 'Tools', 'Settings']) {
    assert.ok(homeText.includes(folder), `/home launcher must show the sidebar folder "${folder}"`)
  }
  assertNoForbiddenText(homeText, '/home')

  await page.click('[aria-label="Toggle Light or Dark Theme"]')
  const darkCheck = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    bg: getComputedStyle(document.querySelector('.bwos-app') || document.body).backgroundColor,
  }))
  assert.equal(darkCheck.theme, 'dark', 'Dark mode toggle must set data-theme="dark"')
  assert.equal(darkCheck.bg, 'rgb(7, 14, 26)', `Dark mode computed bg must be rgb(7, 14, 26), got ${darkCheck.bg}`)
  await page.click('[aria-label="Toggle Light or Dark Theme"]')

  await page.click('[aria-label="Toggle Language"]')
  const dirAfter = await page.evaluate(() => document.documentElement.dir)
  assert.equal(dirAfter, 'rtl', 'Language toggle must switch documentElement.dir to rtl')
  await page.click('[aria-label="Toggle Language"]')

  // 4. /advisor-desk + interactive log mutation -> 200
  await page.goto(`${baseUrl}/advisor-desk`, { waitUntil: 'networkidle' })
  const advText = await page.locator('body').innerText()
  assert.ok(advText.includes('Advisor Desk'), '/advisor-desk must render Advisor Desk')
  await page.fill('input[placeholder="Borrower Full Name"]', 'Zayed Al Nahyan')
  const [advPostRes] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/advisor-desk/entries') && r.request().method() === 'POST'),
    page.click('button[type="submit"]'),
  ])
  assert.equal(advPostRes.status(), 200, 'Advisor Desk log entry POST must return HTTP 200')
  await page.waitForFunction(() => document.body.innerText.includes('Zayed Al Nahyan'), { timeout: 8000 })
  assertNoForbiddenText(await page.locator('body').innerText(), '/advisor-desk')

  // 5. /mortgage-desk (runs CBUAE eligibility + 3-bank proposal with non-zero EMI)
  await page.goto(`${baseUrl}/mortgage-desk`, { waitUntil: 'networkidle' })
  const mdText = await page.locator('body').innerText()
  assert.ok(mdText.includes('CBUAE') || mdText.includes('Eligibility'), '/mortgage-desk must render CBUAE Eligibility Engine')
  await page.click('[data-testid="run-eligibility-btn"]')
  await page.waitForSelector('[data-testid="eligibility-results"]', { timeout: 10000 })
  await page.click('[data-testid="tab-proposal"]')
  const [propPostRes] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/mortgage-desk/proposal') && r.request().method() === 'POST'),
    page.click('[data-testid="generate-proposal-btn"]'),
  ])
  assert.equal(propPostRes.status(), 200, '3-Bank Proposal POST must return HTTP 200')
  await page.waitForSelector('[data-testid="proposal-results"]', { timeout: 10000 })
  const firstEmiText = await page.locator('[data-testid="proposal-emi"]').first().innerText()
  assert.ok(/[1-9]/.test(firstEmiText), `3-Bank Proposal must display non-zero EMI, got: ${firstEmiText}`)
  assertNoForbiddenText(await page.locator('body').innerText(), '/mortgage-desk')

  // 6. /pipeline (all 12 mortgage stages)
  await page.goto(`${baseUrl}/pipeline`, { waitUntil: 'networkidle' })
  const pipeText = await page.locator('body').innerText()
  assert.ok(pipeText.includes('Enquiry') && pipeText.includes('Client Care'), '/pipeline must render all 12 mortgage stages')
  assertNoForbiddenText(pipeText, '/pipeline')

  // 7. /coordinator (5-tab Case Login Coordinator + Smart Next-Step + Info Sheet)
  await page.goto(`${baseUrl}/coordinator`, { waitUntil: 'networkidle' })
  const coordText = await page.locator('body').innerText()
  assert.ok(coordText.includes('Case Logins') || coordText.includes('Coordinator'), '/coordinator must render Case Logins workbench')
  assertNoForbiddenText(coordText, '/coordinator')

  // 7a. New case, step by step as in the phone app: a self-employed UAE national with two co-applicants
  await page.getByRole('button', { name: 'Open a new case' }).click()
  const caseForm = page.getByRole('form', { name: 'Open a new case, step by step' })
  await caseForm.waitFor({ timeout: 10000 })
  for (const step of ['1. Client details', '2. Source', '3. Employment & income', '4. Liabilities', '5. Property & requirement', '6. Co-applicants (if any)', '7. Documents & notes']) {
    assert.equal(await caseForm.getByRole('region', { name: step }).count(), 1, `New case form must show step "${step}"`)
  }
  // Nothing is sent until every required answer is in; the form lists what is missing.
  let earlyPost = false
  const onEarlyPost = (r) => {
    if (r.url().endsWith('/api/v1/case-logins') && r.method() === 'POST') earlyPost = true
  }
  page.on('request', onEarlyPost)
  await caseForm.getByRole('button', { name: /Create Case Login \(\d+ required left\)/ }).click()
  await caseForm.getByRole('alert').filter({ hasText: 'Still needed' }).waitFor({ timeout: 5000 })
  page.off('request', onEarlyPost)
  assert.equal(earlyPost, false, 'An incomplete case must not be sent')

  const chip = (group, name) => caseForm.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true }).click()
  await caseForm.getByLabel('Client full name').fill('Playwright Main Applicant')
  await caseForm.getByLabel('UAE mobile').fill('+971500000101')
  await caseForm.getByLabel('Nationality').fill('Emirati')
  await chip('Residency', 'UAE national')
  await chip('Where did the enquiry come from?', 'WhatsApp')
  await chip('Employment', 'Self-employed (full documents)')
  await caseForm.getByLabel('Employer / company').fill('Playwright Trading LLC')
  await caseForm.getByLabel(/^Monthly income \(AED\)/).fill('45000')
  await caseForm.getByRole('button', { name: 'No loans or credit cards' }).click()
  await chip('Credit history (AECB)', 'Clean')
  await chip('Mortgage purpose', 'Residential Purchase (Ready)')
  await chip('Property status', 'Ready')
  await caseForm.getByLabel('Property value (AED)').fill('2000000')
  await caseForm.getByLabel('Loan amount wanted (AED)').fill('1500000')
  await caseForm.getByRole('button', { name: 'Add Co-Applicant' }).click()
  await caseForm.getByRole('button', { name: 'Add Co-Applicant' }).click()
  await caseForm.getByLabel('Co-applicant 1 full name').fill('Playwright Co One')
  await caseForm.getByLabel('Co-applicant 2 full name').fill('Playwright Co Two')
  await caseForm.getByLabel('Co-applicant 2 residency').selectOption('expat_resident')
  const previewText = await caseForm.getByTestId('nc-doc-preview').innerText()
  assert.ok(previewText.includes('Family Book') && previewText.includes('Co-applicant 2 · Playwright Co Two'), 'Step 7 must preview each applicant\'s documents')
  const [createdRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/case-logins') && r.request().method() === 'POST'),
    caseForm.getByRole('button', { name: 'Create Case Login', exact: true }).click(),
  ])
  assert.equal(createdRes.status(), 201, 'Case Login with co-applicants must be created')
  const createdCase = (await createdRes.json()).caseLogin
  const docNames = (owner) => createdCase.documents.filter((d) => d.owner === owner).map((d) => d.name)
  assert.deepEqual(createdCase.coApplicants.map((c) => c.fullName), ['Playwright Co One', 'Playwright Co Two'])
  assert.deepEqual(docNames('co_borrower'), docNames('main_applicant'), 'Co-applicant 1 must need the main applicant documents')
  assert.ok(docNames('main_applicant').includes('Trade License (Min 2 Years), MOA & Share Certificate'), 'Self-employed choice must set the documents')
  assert.ok(!docNames('main_applicant').includes('UAE Residency Visa Page'), 'A UAE national is not asked for a residency visa')
  assert.ok(docNames('main_applicant').includes('Family Book (Khulasat Al Qaid)'), 'A UAE national is asked for the family book')
  assert.ok(docNames('co_borrower_2').includes('UAE Residency Visa Page'), 'An expat co-applicant is asked for the residency visa')
  assert.equal(createdCase.mainApplicant.employmentType, 'self_employed_full')
  assert.equal(createdCase.mainApplicant.residency, 'UAE national')
  assert.equal(createdCase.mainApplicant.nationality, 'Emirati')
  assert.equal(createdCase.mainApplicant.aecbStatus, 'Clean')
  assert.equal(createdCase.propertyDetails.transactionType, 'Residential Purchase (Ready)')
  assert.equal(createdCase.leadChannel, 'WhatsApp')
  await page.getByText('6. Co-applicant 2').first().waitFor({ timeout: 10000 })
  assert.ok((await page.getByTestId('case-facts-main').innerText()).includes('Playwright Trading LLC'), 'Overview must show the details entered')
  assert.equal(await page.getByLabel('Co-applicant 1 full name').count(), 0, 'Form must close and clear after create')

  // 7a-2. Files upload on the web as in the phone app: a checklist document, other case files, the files library, a deal
  const tinyPdf = (name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% Betterway upload check\n') })
  await page.getByRole('tab', { name: /Document Vault/ }).click()
  const [docUpload] = await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/case-logins\/[^/]+\/documents$/.test(r.url()) && r.request().method() === 'POST'),
    page.locator('input[aria-label^="Upload Passport Copy"]').first().setInputFiles(tinyPdf('passport.pdf')),
  ])
  assert.equal(docUpload.status(), 200, `Checklist document upload must succeed, got ${docUpload.status()}`)
  const otherFiles = page.getByTestId('record-files-case_file')
  const [otherUpload] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/files') && r.request().method() === 'POST'),
    otherFiles.getByLabel('Add files to Other files').setInputFiles(tinyPdf('bank-email.pdf')),
  ])
  assert.equal(otherUpload.status(), 201, `Other case files upload must succeed, got ${otherUpload.status()}`)
  await otherFiles.getByText('bank-email.pdf').waitFor({ timeout: 10000 })

  await page.goto(`${baseUrl}/documents`, { waitUntil: 'networkidle' })
  const [libUpload] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/files/upload') && r.request().method() === 'POST'),
    page.getByLabel('Upload files').setInputFiles([tinyPdf('library-one.pdf'), tinyPdf('library-two.pdf')]),
  ])
  assert.equal(libUpload.status(), 201, `All Files upload must succeed, got ${libUpload.status()}`)
  await page.getByTestId('documents-library').getByText('library-two.pdf').waitFor({ timeout: 10000 })

  const dealId = await page.evaluate(async (ref) => {
    const res = await fetch('/api/e/mortgage_cases?limit=200', { credentials: 'include' })
    const rows = (await res.json()).rows || []
    return rows.find((r) => r.case_no === ref)?.id ?? null
  }, createdCase.refId)
  assert.ok(dealId, 'The new case must be on the deals board')
  await page.goto(`${baseUrl}/e/mortgage_cases/${dealId}`, { waitUntil: 'networkidle' })
  const dealFiles = page.getByTestId('record-files-case')
  const [dealUpload] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/files') && r.request().method() === 'POST'),
    dealFiles.getByLabel('Add files to Files').setInputFiles(tinyPdf('valuation.pdf')),
  ])
  assert.equal(dealUpload.status(), 201, `Deal file upload must succeed, got ${dealUpload.status()}`)
  await dealFiles.getByText('valuation.pdf').waitFor({ timeout: 10000 })

  // 7a-3. A case opened from an enquiry fills in every step and writes the details back to the enquiry
  const enquiryId = await page.evaluate(async () => {
    const res = await fetch('/api/e/leads', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-BW-Client': 'web' },
      body: JSON.stringify({
        company: 'Playwright Enquiry Client',
        phone: '+971500000202',
        nationality: 'Indian',
        residency: 'expat_resident',
        source: 'WhatsApp',
        employment_type: 'salaried',
        employer_name: 'Playwright Employer',
        monthly_income_aed: 30000,
        aecb_status: 'Clean',
        interest: 'Residential Purchase (Ready)',
        property_status: 'Ready',
        emirate: 'Dubai',
        property_value_aed: 1800000,
        est_value: 1400000,
        liabilities_notes: 'No loans or credit cards',
      }),
    })
    const body = await res.json()
    return body.row?.id ?? body.id ?? body.item?.id ?? null
  })
  assert.ok(enquiryId, 'Test enquiry must be created')
  await page.goto(`${baseUrl}/coordinator`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Open a new case' }).click()
  const leadForm = page.getByRole('form', { name: 'Open a new case, step by step' })
  await leadForm.getByLabel('Start from an enquiry').selectOption(String(enquiryId))
  assert.equal(await leadForm.getByLabel('Client full name').inputValue(), 'Playwright Enquiry Client', 'Picking the enquiry fills step 1')
  assert.equal(await leadForm.getByLabel('Employer / company').inputValue(), 'Playwright Employer', 'Picking the enquiry fills step 3')
  await leadForm.getByLabel('Job title').fill('Site Engineer')
  assert.equal(await leadForm.getByLabel('Total credit card limits (AED)').count(), 0, 'An enquiry with no loans fills step 4 ("No loans or credit cards")')
  const [fromLeadRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/case-logins') && r.request().method() === 'POST'),
    leadForm.getByRole('button', { name: 'Create Case Login', exact: true }).click(),
  ])
  assert.equal(fromLeadRes.status(), 201, `Case from an enquiry must be created, got ${fromLeadRes.status()}`)
  const fromLeadBody = await fromLeadRes.json()
  assert.equal(fromLeadBody.leadUpdated?.id, enquiryId, 'The enquiry the case came from must be updated')
  await page.getByText('Enquiry updated').first().waitFor({ timeout: 10000 })
  const enquiryAfter = await page.evaluate(async (id) => {
    const res = await fetch(`/api/e/leads/${id}`, { credentials: 'include' })
    const body = await res.json()
    return body.row ?? body.item ?? body
  }, enquiryId)
  assert.equal(enquiryAfter.job_title, 'Site Engineer', 'A detail added on the case must reach the enquiry')
  assert.equal(enquiryAfter.status, 'Case Logged In')

  // 7b. /client-vault (Standalone 18-Doc CBUAE Client Document Vault)
  await page.goto(`${baseUrl}/client-vault`, { waitUntil: 'networkidle' })
  const vaultText = await page.locator('body').innerText()
  assert.ok(vaultText.includes('Client Document Vault'), '/client-vault must render standalone Client Document Vault')
  assertNoForbiddenText(vaultText, '/client-vault')

  // 8. /calculators + interactive switching across calculators + Amortization Schedule + Branded Export Studio
  await page.goto(`${baseUrl}/calculators`, { waitUntil: 'networkidle' })
  const calcText = await page.locator('body').innerText()
  assert.ok(calcText.includes('Calculators') || calcText.includes('EMI'), '/calculators must render UAE Mortgage Calculators')
  await page.click('[data-testid="calc-btn-cbuae"]')
  await page.waitForFunction(() => document.body.innerText.includes('CBUAE Max Loan by DBR'), { timeout: 5000 })
  await page.click('[data-testid="calc-btn-buyout"]')
  await page.waitForFunction(() => document.body.innerText.includes('Early Settlement Fee'), { timeout: 5000 })
  await page.click('[data-testid="calc-btn-fx"]')
  await page.waitForFunction(() => document.body.innerText.includes('US Dollar (USD)'), { timeout: 5000 })
  await page.click('button:has-text("Branded Export Studio")')
  await page.waitForSelector('[data-testid="document-preview-studio"]', { timeout: 5000 })
  await page.click('[aria-label="Close Studio"]')
  assertNoForbiddenText(await page.locator('body').innerText(), '/calculators')

  // 9. /academy
  await page.goto(`${baseUrl}/academy`, { waitUntil: 'networkidle' })
  const acadText = await page.locator('body').innerText()
  assert.ok(acadText.includes('Betterway') && acadText.includes('Academy'), '/academy must render Betterway Academy')
  assertNoForbiddenText(acadText, '/academy')

  // 10. /studio (40 templates + live generation)
  await page.goto(`${baseUrl}/studio`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="studio-template-count"]', { timeout: 10000 })
  const tplCountText = await page.locator('[data-testid="studio-template-count"]').innerText()
  assert.ok(tplCountText.includes('40'), `/studio must display 40 templates, got: ${tplCountText}`)
  const [genRes] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/studio/generate') && r.request().method() === 'POST'),
    page.click('button:has-text("Generate & Preview Packet")'),
  ])
  assert.equal(genRes.status(), 201, 'Studio template generation POST must return HTTP 201')
  await page.waitForSelector('[role="dialog"]', { timeout: 8000 })
  await page.click('[aria-label="Close Studio"]')
  assertNoForbiddenText(await page.locator('body').innerText(), '/studio')

  // 10c. Batch B UI checks: Owner Staff Manager (/admin/users) & Google Workspace Studio (/integrations)
  await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="owner-staff-manager"]', { timeout: 10000 })
  const adminUsersText = await page.locator('body').innerText()
  assert.ok(adminUsersText.includes('warda@betterwaymortgages.ae'), '/admin/users must render @betterwaymortgages.ae seats')
  assert.ok(adminUsersText.includes('Add Staff Member'), '/admin/users must render Add Staff Member button')
  assertNoForbiddenText(adminUsersText, '/admin/users')

  await page.goto(`${baseUrl}/integrations`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="google-workspace-card"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="ai-omni-studio"]', { timeout: 10000 })
  const intText = await page.locator('body').innerText()
  assert.ok(intText.includes('Google Workspace') && intText.includes('betterwaymortgages.ae'), '/integrations must render Google Workspace studio card')
  assert.ok(intText.includes('AI Models & Omni-Route Studio') && intText.includes('OpenRouter') && intText.includes('Custom Omni-Route Gateway'), '/integrations must render 7-provider AI Omni-Route Studio')
  assertNoForbiddenText(intText, '/integrations')

  await page.goto(`${baseUrl}/ai`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="ai-omni-picker-bar"]', { timeout: 10000 })
  const aiText = await page.locator('body').innerText()
  assert.ok(aiText.includes('Betterway AI Copilot') && aiText.includes('PDPL Shield'), '/ai must render AI Omni-Route Copilot & PDPL Shield')
  assertNoForbiddenText(aiText, '/ai')

  // 10b. Wave 3 Studios: /word-studio, /document-tools, /utilities, /digital-cards, /invoice-designer, /expenses, /reception-qr/poster
  const wave3Checks = [
    { path: '/word-studio', expectText: 'Betterway Word Studio' },
    { path: '/document-tools', expectText: 'Merge PDFs' },
    { path: '/utilities', expectText: '17-Sheet Master Workbook' },
    { path: '/utilities?tab=brochure', expectText: '24-Bank APL Catalog' },
    { path: '/digital-cards', expectText: 'Digital Business Cards' },
    { path: '/invoice-designer', expectText: 'Bilingual Tax Invoice Studio' },
    { path: '/expenses', expectText: 'Expenses & Petty Cash Cashbook' },
    { path: '/reception-qr/poster', expectText: '1193921' },
  ]
  for (const w of wave3Checks) {
    await page.goto(`${baseUrl}${w.path}`, { waitUntil: 'networkidle' })
    const txt = await page.locator('body').innerText()
    assert.ok(txt.includes(w.expectText), `${w.path} must include "${w.expectText}"`)
    assertNoForbiddenText(txt, w.path)
  }

  // 10c. Wave 4 Executive, HR, RBAC, Meetings, Partners, Website Studio, 9-Tab CRM & Demo Scenarios
  const wave4Checks = [
    { path: '/owner-suite', expectText: 'Day-by-Day Executive Operations Matrix' },
    { path: '/team', expectText: '360° Staff HR Dossiers' },
    { path: '/admin/roles', expectText: '40 Granular Permissions' },
    { path: '/meetings', expectText: 'WebRTC Video Room' },
    { path: '/partner-agents', expectText: 'Partner Real Estate Agencies' },
    { path: '/website-studio', expectText: '6-Tab Website CMS Studio' },
    { path: '/crm', expectText: 'CRM Hub & Permanent BW-REF Ledger' },
    { path: '/demo-scenarios', expectText: '16 UAE Mortgage Demo Scenarios' },
    { path: '/social-media', expectText: 'Social Media Hub' },
    { path: '/mobile-apps', expectText: 'Current Latest Deployment Only' },
    { path: '/company-vault', expectText: 'Company & Staff Document Vault' },
    { path: '/admin/settings', expectText: 'Standard UAE Company Systems & Settings' },
  ]
  for (const w4 of wave4Checks) {
    await page.goto(`${baseUrl}${w4.path}`, { waitUntil: 'networkidle' })
    const txt = await page.locator('body').innerText()
    assert.ok(txt.includes(w4.expectText), `${w4.path} must include "${w4.expectText}"`)
    assertNoForbiddenText(txt, w4.path)
  }

  // Verify /admin/settings Duty Timings tab displays Saturday 10:00 AM – 4:00 PM
  await page.goto(`${baseUrl}/admin/settings`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="uae-company-settings"]', { timeout: 10000 })
  await page.click('[data-testid="settings-tab-duty"]')
  await page.waitForSelector('[data-testid="saturday-duty-card"]', { timeout: 5000 })
  const dutyTabText = await page.locator('body').innerText()
  assert.ok(dutyTabText.includes('10:00 AM') && dutyTabText.includes('4:00 PM'), '/admin/settings Duty tab must show Saturday 10:00 AM – 4:00 PM')
  assertNoForbiddenText(dutyTabText, '/admin/settings (duty)')

  // Verify /company-vault switches across Company, Staff & Expiry Radar tabs cleanly
  await page.goto(`${baseUrl}/company-vault`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="company-staff-vault-page"]', { timeout: 10000 })
  await page.click('[data-testid="vault-tab-staff"]')
  await page.waitForFunction(() => document.body.innerText.includes('Live Staff Roster'), { timeout: 5000 })
  await page.click('[data-testid="vault-tab-radar"]')
  await page.waitForFunction(() => document.body.innerText.includes('Unified Expiry Radar'), { timeout: 5000 })
  assertNoForbiddenText(await page.locator('body').innerText(), '/company-vault (tabs)')

  // Verify /onboarding-kits 5-Tab Studio, Owner Team Switcher, Co-Owner Governance Track & DocumentPreviewStudio
  await page.goto(`${baseUrl}/onboarding-kits`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="onboarding-kits-page"]', { timeout: 10000 })
  await page.waitForSelector('[data-testid="onboarding-person-switcher"]', { timeout: 5000 })
  await page.waitForSelector('[data-testid="co-owner-governance-track"]', { timeout: 5000 })
  const onbKitText = await page.locator('body').innerText()
  assert.ok(onbKitText.includes('10:00–16:00') && onbKitText.includes('1193921') && onbKitText.includes('CC5804'), '/onboarding-kits must display Sat 10:00–16:00 GST, DET 1193921 & DUL CC5804')
  assertNoForbiddenText(onbKitText, '/onboarding-kits (tab 1)')

  await page.click('[data-testid="export-onboarding-kit-btn"]')
  await page.waitForSelector('[data-testid="document-preview-studio"]', { timeout: 5000 })
  await page.click('[aria-label="Close Studio"]')

  await page.click('button:has-text("2. Betterway OS (Web) Guide")')
  await page.waitForSelector('[data-testid="onboarding-panel-web"]', { timeout: 5000 })
  assert.ok((await page.locator('body').innerText()).includes('BW-REF-YYYY-XXXXXX'), '/onboarding-kits Tab 2 must document permanent BW-REF lifecycle')

  await page.click('button:has-text("3. Betterway OS App")')
  await page.waitForSelector('[data-testid="onboarding-panel-mobile-os"]', { timeout: 5000 })
  assert.ok(await page.locator('img[src="/brand/betterway-os-ios-icon-3d.png"]').first().isVisible(), '/onboarding-kits Tab 3 must display 3D Betterway OS icon')

  await page.click('button:has-text("4. Betterway Inside")')
  await page.waitForSelector('[data-testid="onboarding-panel-mobile-inside"]', { timeout: 5000 })
  assert.ok(await page.locator('img[src="/brand/betterway-inside-ios-icon-3d.png"]').first().isVisible(), '/onboarding-kits Tab 4 must display 3D Betterway Inside icon')

  await page.click('button:has-text("5. Digital Asset Suite")')
  await page.waitForSelector('[data-testid="onboarding-panel-assets"]', { timeout: 5000 })
  assert.ok(await page.locator('[data-testid="download-all-digital-assets-btn"]').isVisible(), '/onboarding-kits Tab 5 must render 1-Click Download All Assets button')
  assertNoForbiddenText(await page.locator('body').innerText(), '/onboarding-kits (tab 5)')

  // Verify /meetings instant room creation API returns 201
  await page.goto(`${baseUrl}/meetings`, { waitUntil: 'networkidle' })
  const [mtgRes] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/v1/meetings') && r.request().method() === 'POST'),
    page.click('button:has-text("Start Instant Meeting Room")'),
  ])
  assert.equal(mtgRes.status(), 201, 'Instant Meeting Room POST must return HTTP 201')
  await page.waitForFunction(() => document.body.innerText.includes('BW-MTG-'), { timeout: 6000 })

  // Verify /demo-scenarios launches /mortgage-desk with query params prefilled
  await page.goto(`${baseUrl}/demo-scenarios`, { waitUntil: 'networkidle' })
  await page.click('a:has-text("Launch Desk") >> nth=0')
  await page.waitForURL(url => url.pathname === '/mortgage-desk' && url.searchParams.has('propertyValue'), { timeout: 8000 })
  await page.waitForLoadState('networkidle')
  assertNoForbiddenText(await page.locator('body').innerText(), '/mortgage-desk?scenario=...')

  // 11. /inside (standalone app outside OS shell + Vault & WhatsApp Internal/External Chat tabs)
  await page.goto(`${baseUrl}/inside`, { waitUntil: 'networkidle' })
  const insideText = await page.locator('body').innerText()
  assert.ok(insideText.includes('Betterway Inside'), '/inside must render Betterway Inside standalone app')
  await page.click('button:has-text("Team Chat")')
  await page.waitForFunction(
    () =>
      document.body.innerText.includes('Betterway Messenger') &&
      document.body.innerText.includes('Internal Staff & External Partner Bridge'),
    { timeout: 5000 },
  )
  assertNoForbiddenText(await page.locator('body').innerText(), '/inside')

  // 12. /get-app, /get-inside, /privacy
  for (const pubPath of ['/get-app', '/get-inside', '/privacy']) {
    await page.goto(`${baseUrl}${pubPath}`, { waitUntil: 'networkidle' })
    const txt = await page.locator('body').innerText()
    assert.ok(txt.includes('Betterway'), `${pubPath} must render Betterway branding`)
    assertNoForbiddenText(txt, pubPath)
  }

  // 13. Small phone viewport (360x740) zero horizontal overflow verification across core screens
  await page.setViewportSize({ width: 360, height: 740 })
  for (const mobPath of [
    '/owner',
    '/home',
    '/advisor-desk',
    '/mortgage-desk',
    '/pipeline',
    '/calculators',
    '/coordinator',
    '/client-vault',
    '/studio',
    '/word-studio',
    '/document-tools',
    '/utilities',
    '/digital-cards',
    '/invoice-designer',
    '/expenses',
    '/reception-qr/poster',
    '/owner-suite',
    '/team',
    '/company-vault',
    '/onboarding-kits',
    '/onboarding-kits?tab=assets',
    '/admin/settings',
    '/admin/roles',
    '/meetings',
    '/social-media',
    '/mobile-apps',
    '/partner-agents',
    '/website-studio',
    '/crm',
    '/demo-scenarios',
    '/integrations',
    '/ai',
    '/inside',
    '/get-app',
  ]) {
    await page.goto(`${baseUrl}${mobPath}`, { waitUntil: 'networkidle' })
    const dims = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    assert.ok(
      dims.scrollWidth <= dims.clientWidth + 2,
      `Horizontal overflow on 360px mobile viewport at ${mobPath}: scrollWidth=${dims.scrollWidth} clientWidth=${dims.clientWidth}`,
    )
    assertNoForbiddenText(await page.locator('body').innerText(), `${mobPath} (360px)`)
  }

  // 14. Strict Owner-Controlled RBAC Restricted-Advisor E2E Check
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${baseUrl}/admin/roles`, { waitUntil: 'networkidle' })
  const revokeOk = await page.evaluate(async () => {
    const res = await fetch('/api/admin/rbac-matrix', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-BW-Client': 'web' },
      body: JSON.stringify({ overrides: { ADVISOR: { 'crm.cold_calling_desk': false } } }),
    })
    return res.ok
  })
  assert.equal(revokeOk, true, 'Owner must be able to revoke crm.cold_calling_desk for ADVISOR')

  const advisorContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const advisorPage = await advisorContext.newPage()
  advisorPage.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(`[advisor] ${msg.text()}`)
  })
  advisorPage.on('pageerror', err => {
    pageErrors.push(`[advisor] ${err.message}`)
  })
  advisorPage.on('response', res => {
    if (res.url().startsWith(baseUrl) && res.status() >= 400) failedUrls.push(`[advisor] ${res.status()} ${res.url()}`)
    if (res.status() >= 500) server500s.push(`[advisor] ${res.status()} ${res.url()}`)
  })

  try {
    await advisorPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' })
    await advisorPage.fill('input[type="email"]', 'advisor1@betterwaymortgages.ae')
    await advisorPage.fill('input[type="password"]', staffPassword)
    await advisorPage.click('button[type="submit"]')
    await advisorPage.waitForURL(url => url.pathname === '/home', { timeout: 15000 })
    await advisorPage.waitForLoadState('networkidle')

    const advFolderIds = await advisorPage
      .locator('aside[aria-label="Primary Workspace Sidebar"] button[data-folder-id]')
      .evaluateAll(els => els.map(el => el.getAttribute('data-folder-id')))
    assert.equal(
      advFolderIds.includes('accounts'),
      false,
      `Restricted ADVISOR must NOT see Accounts & Compliance folder in sidebar, got: ${JSON.stringify(advFolderIds)}`,
    )

    // Expand all folders to verify Cold Calling and Owner Suite are absent across entire sidebar
    const expandBtn = advisorPage.locator('aside[aria-label="Primary Workspace Sidebar"] button:has-text("Expand all")')
    if (await expandBtn.isVisible()) await expandBtn.click()
    await advisorPage.waitForTimeout(250)
    const advSidebarText = await advisorPage.locator('aside[aria-label="Primary Workspace Sidebar"]').innerText()
    assert.equal(advSidebarText.includes('Cold Calling'), false, 'Revoked Cold Calling must NOT appear in ADVISOR sidebar')
    assert.equal(advSidebarText.includes('Owner Suite'), false, 'Owner Suite must NOT appear in ADVISOR sidebar')
    assert.equal(advSidebarText.includes('Accounts & Compliance'), false, 'Accounts & Compliance must NOT appear in ADVISOR sidebar')
    assert.equal(advSidebarText.includes('Onboarding & Brand Kits'), true, 'Onboarding & Brand Kits must remain accessible to every staff role')

    // Restricted ADVISOR can open /onboarding-kits for their own seat ONLY (zero team switcher, zero Owner playbook)
    await advisorPage.goto(`${baseUrl}/onboarding-kits`, { waitUntil: 'networkidle' })
    await advisorPage.waitForSelector('[data-testid="onboarding-self-locked-badge"]', { timeout: 10000 })
    assert.equal(await advisorPage.locator('[data-testid="onboarding-person-switcher"]').count(), 0, 'Regular ADVISOR must not see team person switcher')
    assert.equal(await advisorPage.locator('[data-testid="co-owner-governance-track"]').count(), 0, 'Regular ADVISOR must not see Co-Owner Sovereign Governance Track')
    assert.equal(await advisorPage.locator('[data-testid="track-mode-owners"]').count(), 0, 'Regular ADVISOR must not see Owners Sovereign Playbook button')

    // Direct navigation to /owner-suite -> Access Restricted screen with 0 restricted data rendered
    await advisorPage.goto(`${baseUrl}/owner-suite`, { waitUntil: 'networkidle' })
    await advisorPage.waitForSelector('[data-testid="rbac-access-restricted"]', { timeout: 10000 })
    const ownerSuiteBlocked = await advisorPage.locator('body').innerText()
    assert.ok(ownerSuiteBlocked.includes('Access Restricted'), '/owner-suite must render Access Restricted for ADVISOR')
    assert.equal(
      ownerSuiteBlocked.includes('Day-by-Day Executive Operations Matrix'),
      false,
      '/owner-suite must render zero restricted executive data for ADVISOR',
    )

    // Direct navigation to /cold-calling -> Access Restricted screen with 0 cold calling data rendered
    await advisorPage.goto(`${baseUrl}/cold-calling`, { waitUntil: 'networkidle' })
    await advisorPage.waitForSelector('[data-testid="rbac-access-restricted"]', { timeout: 10000 })
    const coldCallBlocked = await advisorPage.locator('body').innerText()
    assert.ok(coldCallBlocked.includes('Access Restricted'), '/cold-calling must render Access Restricted when revoked by Owner')
  } finally {
    await advisorContext.close().catch(() => {})
    await page.evaluate(async () => {
      await fetch('/api/admin/rbac-matrix', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-BW-Client': 'web' },
        body: JSON.stringify({ reset: true }),
      })
    })
  }

  assert.deepEqual(pageErrors, [], `Unhandled page errors: ${pageErrors.join(' | ')}`)
  assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(' | ')}`)
  assert.deepEqual(failedUrls, [], `HTTP 4xx/5xx responses: ${failedUrls.join(' | ')}`)
  assert.deepEqual(server500s, [], `Server 5xx responses: ${server500s.join(' | ')}`)

  console.log('PASS: Playwright Desktop (1440x900) & Small-Phone (360x740) E2E suite verified cleanly!')
} catch (err) {
  console.error('PLAYWRIGHT FAILURE DIAGNOSTICS:', {
    url: page ? page.url() : null,
    pageErrors,
    consoleErrors,
    server500s,
    failedUrls,
    serverLogsTail: serverLogs.slice(-2500),
    bodyPreview: page ? (await page.locator('body').innerText().catch(() => '')).slice(0, 600) : '',
  })
  throw err
} finally {
  await browser?.close().catch(() => {})
  serverProc.kill('SIGTERM')
  await new Promise(r => setTimeout(r, 400))
  fs.rmSync(tmpDir, { recursive: true, force: true })
  if (serverLogs.includes('Fatal startup failure')) {
    console.error(serverLogs)
  }
}
