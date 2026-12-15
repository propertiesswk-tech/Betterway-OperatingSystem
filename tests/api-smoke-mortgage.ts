import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ExcelJS from 'exceljs'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySmokePass2026!'
process.env.BW_SESSION_SECRET = 'bw-smoke-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-api-smoke-'))
const dbPath = path.join(tmpDir, 'betterway-smoke.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { openDatabase, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { validateMeta } = await import('../src/shared/entities')
const { BW_COMPANY_ADDRESS, BW_COMPANY_PHONE } = await import('../src/shared/corporate-footer')
const { DEFAULT_LETTERHEAD_PRESETS } = await import('../src/shared/mortgage/document-studio-templates')
const { isTrustedProxyPeer } = await import('../src/server/lib/website-security')

setLocalStorageRootForTests(uploadsDir)
const testDb = openDatabase(dbPath)

function extractSessionCookie(res: { headers: Record<string, any> }): string {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  for (const line of list) {
    const first = line.split(';')[0] ?? ''
    if (first.startsWith(`${COOKIE}=`)) return first
  }
  return ''
}

try {
  // Task 2/4 polish checks
  assert.equal(isTrustedProxyPeer('not-an-ip'), false, 'Invalid peer string must fail net.isIP check')
  assert.equal(isTrustedProxyPeer('127.0.0.1'), true)
  assert.equal(DEFAULT_LETTERHEAD_PRESETS[0]?.address, BW_COMPANY_ADDRESS, 'Letterhead preset 0 address must match BW_COMPANY_ADDRESS')
  assert.equal(DEFAULT_LETTERHEAD_PRESETS[0]?.phone, BW_COMPANY_PHONE, 'Letterhead preset 0 phone must match BW_COMPANY_PHONE')

  await runInDb(testDb, async () => {
    assert.deepEqual(validateMeta(), [], 'validateMeta() must pass with zero errors')
    syncSchema()
    await seedReference()

    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const loginAs = async (email: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = extractSessionCookie(res)
      assert.ok(cookie.includes(`${COOKIE}=`), `Missing ${COOKIE} cookie for ${email}`)
      return { cookie, body: JSON.parse(res.body) }
    }

    const owner = await loginAs('warda@betterwaymortgages.com')
    const advisor = await loginAs('asif@betterwaymortgages.com')

    const ownerHeaders = { cookie: owner.cookie, 'x-bw-client': 'web' }
    const advisorHeaders = { cookie: advisor.cookie, 'x-bw-client': 'web' }

    // 1. /api/meta
    const metaRes = await app.inject({ method: 'GET', url: '/api/meta', headers: ownerHeaders })
    assert.equal(metaRes.statusCode, 200, `/api/meta failed: ${metaRes.body}`)
    const metaJson = JSON.parse(metaRes.body)
    assert.ok(metaJson.entities?.mortgage_cases, '/api/meta must include mortgage_cases')

    // 2. /api/owner/home (Owner 200, Advisor 403)
    const ownerHomeRes = await app.inject({ method: 'GET', url: '/api/owner/home', headers: ownerHeaders })
    assert.equal(ownerHomeRes.statusCode, 200, `/api/owner/home failed: ${ownerHomeRes.body}`)
    const ownerHomeJson = JSON.parse(ownerHomeRes.body)
    assert.ok('pendingDecisions' in ownerHomeJson, '/api/owner/home must report pendingDecisions')
    assert.ok(ownerHomeJson.eInvoicingAlert, '/api/owner/home must include UAE e-invoicing readiness alert')

    const advOwnerHome = await app.inject({ method: 'GET', url: '/api/owner/home', headers: advisorHeaders })
    assert.equal(advOwnerHome.statusCode, 403, 'Advisor must receive 403 on /api/owner/home')

    // 3. /api/decisions (Owner 200, Advisor 403)
    const decRes = await app.inject({ method: 'GET', url: '/api/decisions', headers: ownerHeaders })
    assert.equal(decRes.statusCode, 200, `/api/decisions failed: ${decRes.body}`)
    const decJson = JSON.parse(decRes.body)
    assert.ok(Array.isArray(decJson.decisions), '/api/decisions must return decisions array')

    const advDec = await app.inject({ method: 'GET', url: '/api/decisions', headers: advisorHeaders })
    assert.equal(advDec.statusCode, 403, 'Advisor must receive 403 on /api/decisions')

    // Task 4 polish: Advisor must receive 403 on manual Hikvision biometric punch fallback
    const advHik = await app.inject({
      method: 'POST',
      url: '/api/v1/attendance/hikvision',
      headers: advisorHeaders,
      payload: { employeeNoString: 'BW-007', eventTime: '2026-12-15T09:00:00+04:00' },
    })
    assert.equal(advHik.statusCode, 403, 'Advisor must receive 403 on manual Hikvision punch fallback')

    // 4. /api/bw-ops/dashboard & /api/bw-ops/command-center
    const opsDash = await app.inject({ method: 'GET', url: '/api/bw-ops/dashboard', headers: ownerHeaders })
    assert.equal(opsDash.statusCode, 200, `/api/bw-ops/dashboard failed: ${opsDash.body}`)
    const opsCmd = await app.inject({ method: 'GET', url: '/api/bw-ops/command-center', headers: ownerHeaders })
    assert.equal(opsCmd.statusCode, 200, `/api/bw-ops/command-center failed: ${opsCmd.body}`)

    // 5. /api/advisor-desk/today & /api/mortgage-desk/eligibility
    const advToday = await app.inject({ method: 'GET', url: '/api/advisor-desk/today', headers: advisorHeaders })
    assert.equal(advToday.statusCode, 200, `/api/advisor-desk/today failed: ${advToday.body}`)

    const eligRes = await app.inject({
      method: 'POST',
      url: '/api/mortgage-desk/eligibility',
      headers: ownerHeaders,
      payload: {
        monthlyIncomeAed: 45000,
        propertyValueAed: 2500000,
        existingEmisAed: 0,
        creditCardLimitsAed: 20000,
        residency: 'expat_resident',
        employment: 'salaried',
        firstProperty: true,
      },
    })
    assert.equal(eligRes.statusCode, 200, `/api/mortgage-desk/eligibility failed: ${eligRes.body}`)
    const eligJson = JSON.parse(eligRes.body)
    assert.ok(Array.isArray(eligJson.banks) && eligJson.banks.length > 0)

    // 6. /api/inside/bootstrap
    const insideBoot = await app.inject({ method: 'GET', url: '/api/inside/bootstrap', headers: ownerHeaders })
    assert.equal(insideBoot.statusCode, 200, `/api/inside/bootstrap failed: ${insideBoot.body}`)

    // 7. /api/studio (40 templates)
    const studioRes = await app.inject({ method: 'GET', url: '/api/studio', headers: ownerHeaders })
    assert.equal(studioRes.statusCode, 200, `/api/studio failed: ${studioRes.body}`)
    const studioJson = JSON.parse(studioRes.body)
    assert.equal(studioJson.templates?.length, 40, `Expected 40 Document Studio templates, got ${studioJson.templates?.length}`)

    // 8. /api/academy
    const acadRes = await app.inject({ method: 'GET', url: '/api/academy', headers: ownerHeaders })
    assert.equal(acadRes.statusCode, 200, `/api/academy failed: ${acadRes.body}`)
    const acadJson = JSON.parse(acadRes.body)
    assert.ok(Array.isArray(acadJson.courses) && acadJson.courses.length > 0)

    // 9. /api/commissions + pre-VAT DSA preview
    const commRes = await app.inject({ method: 'GET', url: '/api/commissions', headers: ownerHeaders })
    assert.equal(commRes.statusCode, 200, `/api/commissions failed: ${commRes.body}`)

    const commPrev = await app.inject({
      method: 'POST',
      url: '/api/commissions/preview',
      headers: ownerHeaders,
      payload: { loanAmountAed: 2000000, bankDsaPct: 0.85, thirdPartySplitPct: 20, advisorSplitPct: 50 },
    })
    assert.equal(commPrev.statusCode, 200, `/api/commissions/preview failed: ${commPrev.body}`)
    const commPrevJson = JSON.parse(commPrev.body)
    assert.equal(commPrevJson.grossBankDsaAed, 17000)
    assert.equal(commPrevJson.ftaVat5PctAed, 850)
    assert.equal(commPrevJson.thirdPartyPayoutAed, 3400)
    assert.equal(commPrevJson.advisorPayoutAed, 6800)

    // 10. CRUD /api/e/mortgage_cases (POST -> GET -> PATCH)
    const createCase = await app.inject({
      method: 'POST',
      url: '/api/e/mortgage_cases',
      headers: ownerHeaders,
      payload: {
        client_name: 'Nadia Al Suwaidi',
        borrower_phone: '+971509998877',
        borrower_email: 'nadia@example.ae',
        property_value_aed: 3000000,
        loan_amount_aed: 2400000,
        stage: '04_COLLECT_PAPERS',
      },
    })
    assert.equal(createCase.statusCode, 201, `POST /api/e/mortgage_cases failed: ${createCase.body}`)
    const createdCase = JSON.parse(createCase.body)
    assert.ok(createdCase.id)

    const getCase = await app.inject({ method: 'GET', url: `/api/e/mortgage_cases/${createdCase.id}`, headers: ownerHeaders })
    assert.equal(getCase.statusCode, 200, `GET /api/e/mortgage_cases/:id failed: ${getCase.body}`)

    const patchCase = await app.inject({
      method: 'PATCH',
      url: `/api/e/mortgage_cases/${createdCase.id}`,
      headers: ownerHeaders,
      payload: { stage: '05_SUBMIT' },
    })
    assert.equal(patchCase.statusCode, 200, `PATCH /api/e/mortgage_cases/:id failed: ${patchCase.body}`)
    assert.equal(JSON.parse(patchCase.body).stage, '05_SUBMIT')

    // 11. /api/lists (create custom list + add row)
    const listCreate = await app.inject({
      method: 'POST',
      url: '/api/lists',
      headers: ownerHeaders,
      payload: {
        title: 'Priority Bank Followups',
        columns: [
          { key: 'bank', label: 'Bank', type: 'text' },
          { key: 'status', label: 'Status', type: 'text' },
        ],
      },
    })
    assert.ok(listCreate.statusCode === 200 || listCreate.statusCode === 201, `POST /api/lists failed: ${listCreate.body}`)
    const createdList = JSON.parse(listCreate.body)
    assert.ok(createdList.key)

    const rowAdd = await app.inject({
      method: 'POST',
      url: `/api/lists/${createdList.key}/rows`,
      headers: ownerHeaders,
      payload: { data: { bank: 'ADCB', status: 'Pre-Approval Pending' } },
    })
    assert.ok(rowAdd.statusCode === 200 || rowAdd.statusCode === 201, `POST /api/lists/:key/rows failed: ${rowAdd.body}`)

    // 12. /api/utilities/master-backup-excel (17 sheets) & /api/utilities/proposal-excel
    const backupRes = await app.inject({ method: 'GET', url: '/api/utilities/master-backup-excel', headers: ownerHeaders })
    assert.equal(backupRes.statusCode, 200, `/api/utilities/master-backup-excel failed: ${backupRes.body}`)
    assert.equal(backupRes.rawPayload.slice(0, 2).toString('utf8'), 'PK', 'Master backup must be valid ZIP/XLSX buffer')
    const masterWb = new ExcelJS.Workbook()
    await masterWb.xlsx.load(backupRes.rawPayload as unknown as ArrayBuffer)
    assert.equal(masterWb.worksheets.length, 17, `Master backup must contain 17 sheets, got ${masterWb.worksheets.length}`)

    const propExcel = await app.inject({
      method: 'POST',
      url: '/api/utilities/proposal-excel',
      headers: ownerHeaders,
      payload: {
        clientName: 'Nadia Al Suwaidi',
        propertyValueAed: 3000000,
        options: [
          { bankCode: 'ENBD', loanProfile: 'STL', financePct: 80, tenureMonths: 300 },
          { bankCode: 'FAB', loanProfile: 'STL', financePct: 80, tenureMonths: 300 },
        ],
      },
    })
    assert.equal(propExcel.statusCode, 200, `/api/utilities/proposal-excel failed: ${propExcel.body}`)
    assert.equal(propExcel.rawPayload.slice(0, 2).toString('utf8'), 'PK', 'Proposal workbook must be valid ZIP/XLSX buffer')

    // 13. Document Studio PDF render + PDPL PII Shielded AI chat
    const studioPdf = await app.inject({
      method: 'POST',
      url: '/api/studio/render-pdf',
      headers: ownerHeaders,
      payload: {
        title: 'Client Engagement Mandate & KFS',
        referenceCode: 'BW-MANDATE-2026-001',
        content: 'AED 0 Client Broker Fee · UAE CBUAE LTV/DBR Advisory Agreement',
        customization: { show: { header: true, footer: true, pageNumbers: true } },
      },
    })
    assert.equal(studioPdf.statusCode, 200, `/api/studio/render-pdf failed: ${studioPdf.body}`)
    assert.equal(studioPdf.rawPayload.slice(0, 5).toString('utf8'), '%PDF-', 'Studio PDF output must start with %PDF-')

    const aiRes = await app.inject({
      method: 'POST',
      url: '/api/ai/chat',
      headers: ownerHeaders,
      payload: { prompt: 'Summarize LTV for client 784-1990-1234567-1 and AE070331234567890123456 buying AED 2,500,000 apartment.' },
    })
    assert.equal(aiRes.statusCode, 200, `/api/ai/chat failed: ${aiRes.body}`)
    const aiJson = JSON.parse(aiRes.body)
    assert.ok(aiJson.piiRedactions >= 2, 'Omni AI must redact EID & IBAN via PDPL PII shield')
    assert.equal(String(aiJson.sanitizedPrompt).includes('784-1990-1234567-1'), false)

    await app.close()
  })

  console.log('ALL BETTERWAY MORTGAGE API SMOKE TESTS PASSED!')
} finally {
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
