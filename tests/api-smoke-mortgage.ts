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

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { createSession } = await import('../src/server/auth')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { validateMeta } = await import('../src/shared/entities')
const { BW_COMPANY_ADDRESS, BW_COMPANY_PHONE } = await import('../src/shared/corporate-footer')
const { DEFAULT_LETTERHEAD_PRESETS } = await import('../src/shared/mortgage/document-studio-templates')
const { isTrustedProxyPeer } = await import('../src/server/lib/website-security')
const { dispatchPushWithLiveDedup } = await import('../src/server/routes/push')
const { applySectionCustomization } = await import('../src/server/routes/studio')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_smoke_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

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

    const owner = await loginAs('warda@betterwaymortgages.ae')
    const shabib = await loginAs('shabib@betterwaymortgages.ae')
    const officeAdmin = await loginAs('admin@betterwaymortgages.ae')
    const hrManager = await loginAs('hr@betterwaymortgages.ae')
    const itUser = await loginAs('marketing@betterwaymortgages.ae')
    const advisor = await loginAs('advisor1@betterwaymortgages.ae')

    const ownerHeaders = { cookie: owner.cookie, 'x-bw-client': 'web' }
    const shabibHeaders = { cookie: shabib.cookie, 'x-bw-client': 'web' }
    const officeAdminHeaders = { cookie: officeAdmin.cookie, 'x-bw-client': 'web' }
    const hrHeaders = { cookie: hrManager.cookie, 'x-bw-client': 'web' }
    const itHeaders = { cookie: itUser.cookie, 'x-bw-client': 'web' }
    const advisorHeaders = { cookie: advisor.cookie, 'x-bw-client': 'web' }

    // Create an external Client Portal session (party_id = 1) to verify portal RBAC fail-closed guards
    const portalNow = new Date().toISOString()
    const portalUserId = q.insert(
      `INSERT INTO users(name, email, role_id, designation, active, must_change_password, party_id, created_at, updated_at)
       VALUES (?, ?, NULL, 'Client', 1, 0, 1, ?, ?)`,
      'Portal Client',
      'portal.client@example.ae',
      portalNow,
      portalNow,
    )
    const portalSess = createSession(portalUserId)
    const portalHeaders = { cookie: `${COOKIE}=${portalSess.token}`, 'x-bw-client': 'web' }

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
    assert.ok(insideBoot.json().photos && typeof insideBoot.json().photos === 'object', 'Inside shows the photos next to the names')

    // 7. /api/studio (40 templates)
    const studioRes = await app.inject({ method: 'GET', url: '/api/studio', headers: ownerHeaders })
    assert.equal(studioRes.statusCode, 200, `/api/studio failed: ${studioRes.body}`)
    const studioJson = JSON.parse(studioRes.body)
    assert.equal(studioJson.templates?.length, 40, `Expected 40 Letters & Templates, got ${studioJson.templates?.length}`)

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

    // 13. Letters & Templates PDF render + PDPL PII Shielded AI chat
    const studioPdf = await app.inject({
      method: 'POST',
      url: '/api/studio/render-pdf',
      headers: ownerHeaders,
      payload: {
        title: 'Client Engagement Client Agreement & KFS',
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

    // 14. Fix Round 1: Commission AED precision (zero 100x inflation)
    const commCreate = await app.inject({
      method: 'POST',
      url: '/api/commissions',
      headers: ownerHeaders,
      payload: {
        mortgage_case_id: createdCase.id,
        advisor_id: advisor.body.user.id,
        loanAmountAed: 2000000,
        bankDsaPct: 0.85,
        thirdPartySplitPct: 20,
        advisorSplitPct: 50,
      },
    })
    assert.equal(commCreate.statusCode, 201, `POST /api/commissions failed: ${commCreate.body}`)
    const commList = await app.inject({ method: 'GET', url: '/api/commissions', headers: ownerHeaders })
    assert.equal(commList.statusCode, 200, `GET /api/commissions failed: ${commList.body}`)
    const commListJson = JSON.parse(commList.body)
    const createdComm = (commListJson.commissions ?? []).find((c: any) => Number(c.mortgage_case_id) === Number(createdCase.id))
    assert.ok(createdComm, 'Created commission must be returned by GET /api/commissions')
    assert.equal(createdComm.loanAmountAed, 2000000, 'Loan AED must not be inflated 100x')
    assert.equal(createdComm.grossCommissionAed, 17000, 'Gross Bank DSA must equal exact AED 17,000')
    assert.equal(createdComm.thirdPartyShareAed, 3400, 'Third-party share must equal exact AED 3,400')
    assert.equal(createdComm.companyNetPoolAed, 13600, 'Company net pool must equal exact AED 13,600')
    assert.equal(createdComm.advisorShareAed, 6800, 'Advisor share must equal exact AED 6,800')
    assert.equal(createdComm.companyShareAed, 6800, 'Company share must equal exact AED 6,800')

    // 15. Fix Round 1: CRUD PATCH / bulk RBAC row isolation, readonly field guard & Master Log gate
    const advPatchForeign = await app.inject({
      method: 'PATCH',
      url: `/api/e/mortgage_cases/${createdCase.id}`,
      headers: advisorHeaders,
      payload: { stage: '08_FOL' },
    })
    assert.ok(
      advPatchForeign.statusCode === 403 || advPatchForeign.statusCode === 404,
      `Advisor PATCH on another owner case must fail with 403/404, got ${advPatchForeign.statusCode}`,
    )

    const advBulkForeign = await app.inject({
      method: 'POST',
      url: '/api/e/mortgage_cases/bulk',
      headers: advisorHeaders,
      payload: { ids: [createdCase.id], action: 'update', patch: { stage: '08_FOL' } },
    })
    assert.ok(
      advBulkForeign.statusCode === 403 || advBulkForeign.statusCode === 404,
      `Advisor bulk update on another case must fail with 403/404, got ${advBulkForeign.statusCode}`,
    )

    const advCreateCase = await app.inject({
      method: 'POST',
      url: '/api/e/mortgage_cases',
      headers: advisorHeaders,
      payload: {
        client_name: 'Advisor Own Borrower',
        borrower_phone: '+971504443322',
        borrower_email: 'adv.borrower@example.ae',
        property_value_aed: 1800000,
        loan_amount_aed: 1440000,
        stage: '04_COLLECT_PAPERS',
      },
    })
    assert.equal(advCreateCase.statusCode, 201, `Advisor POST /api/e/mortgage_cases failed: ${advCreateCase.body}`)
    const advCase = JSON.parse(advCreateCase.body)

    const advPatchOwn = await app.inject({
      method: 'PATCH',
      url: `/api/e/mortgage_cases/${advCase.id}`,
      headers: advisorHeaders,
      payload: { case_no: 'HACKED-999', stage: '05_SUBMIT' },
    })
    assert.equal(advPatchOwn.statusCode, 200, `Advisor PATCH own case failed: ${advPatchOwn.body}`)
    const advPatchedJson = JSON.parse(advPatchOwn.body)
    assert.equal(advPatchedJson.stage, '05_SUBMIT')
    assert.equal(advPatchedJson.case_no, advCase.case_no, 'Readonly field case_no must ignore PATCH tamper')

    const masterCsv = await app.inject({
      method: 'POST',
      url: '/api/e/banks/import.csv',
      headers: officeAdminHeaders,
      payload: { csv: 'code,slug,name,short_name,bank_type\nTESTBNK,test-bank-pjsc,Test Bank PJSC,TESTBNK,Conventional' },
    })
    assert.equal(masterCsv.statusCode, 202, `Non-owner master import.csv must return 202 approval gate: ${masterCsv.body}`)
    const masterCsvJson = JSON.parse(masterCsv.body)
    assert.equal(masterCsvJson.pendingOwnerApproval, true)
    const changeReqId = Number(masterCsvJson.changeRequestIds?.[0])
    assert.ok(changeReqId > 0, 'Master CSV gate must return changeRequestId')

    // 16. Fix Round 1: Executive Decisions master_log + seal sync
    const decideMaster = await app.inject({
      method: 'POST',
      url: `/api/decisions/${changeReqId}/decide`,
      headers: ownerHeaders,
      payload: { kind: 'master_log', decision: 'APPROVED', note: 'Approved test bank' },
    })
    assert.equal(decideMaster.statusCode, 200, `POST /api/decisions master_log decide failed: ${decideMaster.body}`)
    assert.ok(
      q.val<number>(`SELECT id FROM banks WHERE code = 'TESTBNK' AND deleted_at IS NULL`),
      'Approving master_log decision must materialize approved bank record',
    )

    const sealCreate = await app.inject({
      method: 'POST',
      url: '/api/seal-approvals',
      headers: advisorHeaders,
      payload: { document_title: 'Seal Verification Mandate', reason: 'Closing issuance' },
    })
    assert.equal(sealCreate.statusCode, 201, `POST /api/seal-approvals failed: ${sealCreate.body}`)
    const sealJson = JSON.parse(sealCreate.body)
    const decideSeal = await app.inject({
      method: 'POST',
      url: `/api/decisions/${sealJson.id}/decide`,
      headers: ownerHeaders,
      payload: { kind: 'seal', decision: 'APPROVED', note: 'Seal granted' },
    })
    assert.equal(decideSeal.statusCode, 200, `POST /api/decisions seal decide failed: ${decideSeal.body}`)
    assert.equal(
      q.val<string>(`SELECT status FROM owner_approvals WHERE id = ?`, sealJson.approvalId),
      'APPROVED',
      'Deciding seal must synchronize paired owner_approvals row so no stale decision remains',
    )
    const decAfter = JSON.parse((await app.inject({ method: 'GET', url: '/api/decisions', headers: ownerHeaders })).body)
    assert.equal(
      (decAfter.decisions ?? []).some((d: any) => (d.kind === 'seal' && d.id === sealJson.id) || (d.kind === 'master_log' && d.id === changeReqId)),
      false,
      'Decided seal and master_log items must disappear from pending /api/decisions',
    )

    // 16b. Fix Round 2: Full 2-of-2 Co-Owner delete decision lifecycle via kind: 'delete'
    const campCreate = await app.inject({
      method: 'POST',
      url: '/api/e/campaigns',
      headers: itHeaders,
      payload: { name: 'Disposable Campaign For 2-of-2 Delete' },
    })
    assert.equal(campCreate.statusCode, 201, `POST /api/e/campaigns failed: ${campCreate.body}`)
    const camp = JSON.parse(campCreate.body)

    const delQueueRes = await app.inject({
      method: 'DELETE',
      url: `/api/e/campaigns/${camp.id}?reason=${encodeURIComponent('Duplicate campaign test')}`,
      headers: itHeaders,
    })
    assert.equal(delQueueRes.statusCode, 200, `DELETE /api/e/campaigns/:id failed: ${delQueueRes.body}`)
    const delQueueJson = JSON.parse(delQueueRes.body)
    assert.equal(delQueueJson.pending_owner_approval, true)
    const binReqId = Number(delQueueJson.bin_request_id)
    assert.ok(binReqId > 0, 'Pending delete bin request ID must be returned')

    const delStep1 = await app.inject({
      method: 'POST',
      url: `/api/decisions/${binReqId}/decide`,
      headers: ownerHeaders,
      payload: { kind: 'delete', decision: 'APPROVED', note: 'Warda 1-of-2 approved' },
    })
    assert.equal(delStep1.statusCode, 200, `Warda delete step 1 failed: ${delStep1.body}`)
    assert.equal(JSON.parse(delStep1.body).status, 'Owner 1 Approved')
    assert.equal(
      q.val<string>(`SELECT status FROM recycle_bin_requests WHERE id = ?`, binReqId),
      'Owner 1 Approved',
      'recycle_bin_requests must move to Owner 1 Approved after first Co-Owner sign-off',
    )
    assert.equal(
      q.val<string | null>(`SELECT deleted_at FROM campaigns WHERE id = ?`, camp.id),
      null,
      'Target record must NOT be deleted after only 1-of-2 Co-Owner approval',
    )
    const decMid = JSON.parse((await app.inject({ method: 'GET', url: '/api/decisions', headers: shabibHeaders })).body)
    assert.equal(
      (decMid.decisions ?? []).some((d: any) => d.kind === 'delete' && Number(d.id) === binReqId && d.status === 'Owner 1 Approved'),
      true,
      'Owner 1 Approved delete request must remain visible in /api/decisions for second Co-Owner',
    )

    const delStep2 = await app.inject({
      method: 'POST',
      url: `/api/decisions/${binReqId}/decide`,
      headers: shabibHeaders,
      payload: { kind: 'delete', decision: 'APPROVED', note: 'Shabib 2-of-2 approved' },
    })
    assert.equal(delStep2.statusCode, 200, `Shabib delete step 2 failed: ${delStep2.body}`)
    assert.equal(JSON.parse(delStep2.body).status, 'Approved & Permanently Deleted')
    assert.equal(
      q.val<string>(`SELECT status FROM recycle_bin_requests WHERE id = ?`, binReqId),
      'Approved & Permanently Deleted',
      'recycle_bin_requests must move to Approved & Permanently Deleted after 2-of-2 sign-off',
    )
    assert.ok(
      q.val<string | null>(`SELECT deleted_at FROM campaigns WHERE id = ?`, camp.id),
      'Target record must be soft-deleted once 2-of-2 Co-Owner approval completes',
    )
    const decFinal = JSON.parse((await app.inject({ method: 'GET', url: '/api/decisions', headers: ownerHeaders })).body)
    assert.equal(
      (decFinal.decisions ?? []).some((d: any) => d.kind === 'delete' && Number(d.id) === binReqId),
      false,
      'Completed 2-of-2 delete request must disappear from pending /api/decisions',
    )

    // 17. Fix Round 1: CRM Vault + Inside Vault + Master Backup & Search & Mobile RBAC
    const vaultCreate = await app.inject({
      method: 'POST',
      url: '/api/crm-vault/leads',
      headers: ownerHeaders,
      payload: {
        client_name: 'Vault VIP',
        phone: '+971507778899',
        assigned_user_id: advisor.body.user.id,
        community_area: 'Palm Jumeirah',
      },
    })
    assert.equal(vaultCreate.statusCode, 201, `POST /api/crm-vault/leads failed: ${vaultCreate.body}`)
    const vaultJson = JSON.parse(vaultCreate.body)
    assert.ok(String(vaultJson.vaultRef).startsWith('VLT-'), `vaultRef must match VLT- prefix, got ${vaultJson.vaultRef}`)
    assert.equal(vaultJson.phoneLast4, '8899')

    const matchingLeadCreate = await app.inject({
      method: 'POST',
      url: '/api/e/leads',
      headers: ownerHeaders,
      payload: {
        company: 'Public Copy',
        contact_name: 'Public Copy',
        phone: '+971507778899',
        owner_id: advisor.body.user.id,
        status: 'New',
      },
    })
    assert.equal(matchingLeadCreate.statusCode, 201, `POST /api/e/leads failed: ${matchingLeadCreate.body}`)

    const insideVault = await app.inject({ method: 'GET', url: '/api/inside/vault', headers: advisorHeaders })
    assert.equal(insideVault.statusCode, 200, `GET /api/inside/vault failed: ${insideVault.body}`)
    const insideVaultJson = JSON.parse(insideVault.body)
    assert.ok(
      (insideVaultJson.leads ?? []).some((l: any) => l.phone_last4 === '8899' && l.vault_ref === vaultJson.vaultRef),
      'Advisor must see assigned vault lead ref & phone_last4 via /api/inside/vault',
    )

    const backupHr = await app.inject({ method: 'GET', url: '/api/utilities/master-backup-excel', headers: hrHeaders })
    assert.equal(backupHr.statusCode, 403, 'HR_MANAGER must receive 403 on company master-backup-excel')
    const backupIt = await app.inject({ method: 'GET', url: '/api/utilities/master-backup-excel', headers: itHeaders })
    assert.equal(backupIt.statusCode, 403, 'IT_MARKETING must receive 403 on company master-backup-excel')
    const backupPortal = await app.inject({ method: 'GET', url: '/api/utilities/master-backup-excel', headers: portalHeaders })
    assert.equal(backupPortal.statusCode, 403, 'Portal user must receive 403 on company master-backup-excel')

    const backupAdv = await app.inject({ method: 'GET', url: '/api/utilities/master-backup-excel', headers: advisorHeaders })
    assert.equal(backupAdv.statusCode, 200, `Advisor scoped master-backup-excel failed: ${backupAdv.body}`)
    const advWb = new ExcelJS.Workbook()
    await advWb.xlsx.load(backupAdv.rawPayload as unknown as ArrayBuffer)
    const leadsSheet = advWb.getWorksheet('03_Daily_Leads_CRM')
    assert.ok(leadsSheet, '03_Daily_Leads_CRM sheet must exist in backup workbook')
    let foundPlaintextVaultPhone = false
    let foundVaultRedactedRow = false
    leadsSheet!.eachRow(row => {
      row.eachCell(cell => {
        const text = String(cell.value ?? '')
        if (text.includes('507778899')) foundPlaintextVaultPhone = true
        if (text.includes('Vault Protected Lead #')) foundVaultRedactedRow = true
      })
    })
    assert.equal(foundVaultRedactedRow, true, 'Assigned matching lead must render as Vault Protected Lead # in Advisor backup')
    assert.equal(foundPlaintextVaultPhone, false, 'Vault lead plaintext phone must be masked in Advisor backup workbook')

    const searchPortal = await app.inject({ method: 'POST', url: '/api/utilities/search', headers: portalHeaders, payload: { q: 'Nadia' } })
    assert.equal(searchPortal.statusCode, 403, 'Portal user must receive 403 on /api/utilities/search')
    const searchHr = await app.inject({ method: 'POST', url: '/api/utilities/search', headers: hrHeaders, payload: { q: 'Nadia' } })
    assert.equal(searchHr.statusCode, 200)
    const searchHrJson = JSON.parse(searchHr.body)
    assert.deepEqual(searchHrJson.cases, [], 'HR_MANAGER search must return zero mortgage cases')
    assert.deepEqual(searchHrJson.leads, [], 'HR_MANAGER search must return zero CRM leads')

    const searchAdv = await app.inject({ method: 'POST', url: '/api/utilities/search', headers: advisorHeaders, payload: { q: 'Nadia' } })
    assert.equal(searchAdv.statusCode, 200)
    assert.equal(
      (JSON.parse(searchAdv.body).cases ?? []).some((c: any) => Number(c.id) === Number(createdCase.id)),
      false,
      'Advisor search must not leak another advisor/owner mortgage case',
    )

    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cases', headers: portalHeaders })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/leads', headers: portalHeaders })).statusCode, 403)
    // HR and marketing take their own leads forward: they open the lists, but nobody else's cases, and marketing nobody else's leads.
    for (const [who, headers] of [['HR', hrHeaders], ['IT & Marketing', itHeaders]] as const) {
      const cases = await app.inject({ method: 'GET', url: '/api/v1/cases', headers })
      assert.equal(cases.statusCode, 200)
      assert.deepEqual(cases.json().cases, [], `${who} must not see the mortgage cases of other people`)
      assert.equal((await app.inject({ method: 'GET', url: `/api/e/mortgage_cases/${createdCase.id}`, headers })).statusCode, 404)
    }
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/leads', headers: hrHeaders })).statusCode, 200)
    const v1LeadsIt = await app.inject({ method: 'GET', url: '/api/v1/leads', headers: itHeaders })
    assert.equal(v1LeadsIt.statusCode, 200)
    assert.deepEqual(v1LeadsIt.json().leads, [], 'IT & Marketing must not see the leads of other people')
    const v1CasesAdv = await app.inject({ method: 'GET', url: '/api/v1/cases', headers: advisorHeaders })
    assert.equal(v1CasesAdv.statusCode, 200)
    assert.equal(
      (JSON.parse(v1CasesAdv.body).cases ?? []).some((c: any) => Number(c.id) === Number(createdCase.id)),
      false,
      'Mobile /api/v1/cases must scope advisor to own cases only',
    )

    // 18. Fix Round 1: Panel, Video Calls, Market Pulse & Closing Cheques SQL alignments
    const panelComment = await app.inject({
      method: 'POST',
      url: `/api/panel/mortgage_cases/${createdCase.id}/comments`,
      headers: ownerHeaders,
      payload: { body: 'Bank valuation ordered cleanly' },
    })
    assert.equal(panelComment.statusCode, 201, `POST panel comment failed: ${panelComment.body}`)

    const panelLink = await app.inject({
      method: 'POST',
      url: `/api/panel/mortgage_cases/${createdCase.id}/links`,
      headers: ownerHeaders,
      payload: { to_entity: 'mortgage_cases', to_id: advCase.id, relation: 'related' },
    })
    assert.equal(panelLink.statusCode, 201, `POST panel link failed: ${panelLink.body}`)

    const callRes = await app.inject({
      method: 'POST',
      url: '/api/v1/calls',
      headers: ownerHeaders,
      payload: { entity: 'mortgage_cases', record_id: createdCase.id },
    })
    assert.equal(callRes.statusCode, 201, `POST /api/v1/calls failed: ${callRes.body}`)

    const pulseRes = await app.inject({ method: 'GET', url: '/api/bw-ops/market-pulse', headers: ownerHeaders })
    assert.equal(pulseRes.statusCode, 200, `GET /api/bw-ops/market-pulse failed: ${pulseRes.body}`)
    const pulseJson = JSON.parse(pulseRes.body)
    assert.ok(Array.isArray(pulseJson.communities) && Array.isArray(pulseJson.banks))

    const dossierCreate = await app.inject({
      method: 'POST',
      url: '/api/owner-suite/closing-dossiers',
      headers: ownerHeaders,
      payload: { title: 'Dubai Hills Closing Dossier', client_name: 'Nadia Al Suwaidi' },
    })
    assert.equal(dossierCreate.statusCode, 201, `POST closing-dossiers failed: ${dossierCreate.body}`)
    const dossierId = JSON.parse(dossierCreate.body).id
    const chequeCreate = await app.inject({
      method: 'POST',
      url: `/api/owner-suite/closing-dossiers/${dossierId}/cheques`,
      headers: ownerHeaders,
      payload: { cheque_no: 'CHQ-101', amount_aed: 500000, purpose: 'Seller Manager Cheque' },
    })
    assert.equal(chequeCreate.statusCode, 201, `POST closing cheque failed: ${chequeCreate.body}`)

    // 19. Fix Round 1: Admin settings hygiene, 409 duplicate user, Studio customization PDF & Push graceful noop
    await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'advisor1@betterwaymortgages.ae' } })
    await app.inject({ method: 'POST', url: '/api/auth/qr-session' })
    const adminSettings = await app.inject({ method: 'GET', url: '/api/admin/settings', headers: ownerHeaders })
    assert.equal(adminSettings.statusCode, 200)
    const settingKeys = Object.keys(JSON.parse(adminSettings.body).settings ?? {})
    assert.equal(
      settingKeys.some(k => k.startsWith('pw_reset:') || k.startsWith('qr_login:')),
      false,
      'GET /api/admin/settings must never leak pw_reset: or qr_login: ephemeral tokens',
    )

    const dupUserRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: ownerHeaders,
      payload: { name: 'Duplicate Staff', email: 'advisor1@betterwaymortgages.ae', password: 'StrongPassword2026!' },
    })
    assert.equal(dupUserRes.statusCode, 409, `Duplicate staff email must return 409, got ${dupUserRes.statusCode}`)

    const studioGen = await app.inject({
      method: 'POST',
      url: '/api/studio/generate',
      headers: ownerHeaders,
      payload: {
        title: 'Customized Engagement Mandate',
        bodyText: '[Intro]\nVisible clause\n[SecretFee]\nHidden clause',
        includeSeal: true,
        includeSignature: true,
      },
    })
    assert.equal(studioGen.statusCode, 201, `POST /api/studio/generate failed: ${studioGen.body}`)
    const studioDocId = JSON.parse(studioGen.body).document.id
    const custQuery = encodeURIComponent(JSON.stringify({ hiddenSections: ['SecretFee'], sectionOverrides: { Intro: 'Updated intro clause' } }))
    const studioDocPdf = await app.inject({
      method: 'GET',
      url: `/api/studio/docs/${studioDocId}/pdf?customization=${custQuery}`,
      headers: ownerHeaders,
    })
    assert.equal(studioDocPdf.statusCode, 200, `GET /api/studio/docs/:id/pdf failed: ${studioDocPdf.body}`)
    assert.equal(studioDocPdf.rawPayload.slice(0, 5).toString('utf8'), '%PDF-', 'Customized studio doc PDF must start with %PDF-')

    const dollarCustomized = applySectionCustomization(
      '<section data-section="Fee">Old</section>\n[Clause]\nOriginal',
      { sectionOverrides: { Fee: 'Fee $100 and $$50', Clause: 'AED 5,000 ($1 fee)' } },
    )
    assert.ok(dollarCustomized.includes('Fee $100 and $$50'), 'Section override must preserve literal $1 and $$ tokens in HTML sections')
    assert.ok(dollarCustomized.includes('AED 5,000 ($1 fee)'), 'Section override must preserve literal $1 tokens in bracket sections')

    const pushSub = await app.inject({
      method: 'POST',
      url: '/api/push/subscribe',
      headers: advisorHeaders,
      payload: { endpoint: 'https://push.example.com/sub-1', keys: { p256dh: 'p256', auth: 'auth' } },
    })
    assert.equal(pushSub.statusCode, 201, `POST /api/push/subscribe failed: ${pushSub.body}`)

    const pushRes = await dispatchPushWithLiveDedup(advisor.body.user.id, {
      title: 'Deal Update',
      body: 'Bank valuation cleared',
      url: '/cases',
      tag: 'case',
      liveKey: 'evt-push-test-1',
      channel: 'web_push',
    })
    assert.equal(pushRes.configured, false, 'Unconfigured push transport must report configured: false gracefully')
    assert.equal(pushRes.delivered, 0)
    assert.equal(pushRes.targets, 1)

    const liveAckRes = await app.inject({
      method: 'POST',
      url: '/api/inside/live-ack',
      headers: advisorHeaders,
      payload: { eventId: 'evt-push-test-1' },
    })
    assert.equal(liveAckRes.statusCode, 200)
    const pushDedup = await dispatchPushWithLiveDedup(advisor.body.user.id, {
      title: 'Deal Update',
      body: 'Bank valuation cleared',
      url: '/cases',
      tag: 'case',
      liveKey: 'evt-push-test-1',
      channel: 'web_push',
    })
    assert.equal(pushDedup.skipped, true)
    assert.equal(pushDedup.reason, 'live_ack_deduplicated')

    // 20. Batch B: Legacy .com -> .ae migration & login fallback + Owner Staff Manager CRUD/Password Reset + Google Workspace SSO Security
    const { migrateLegacyBwEmails } = await import('../src/server/seed')
    const { validateGoogleSsoProfile } = await import('../src/server/integrations/google-workspace')
    const { MASK } = await import('../src/server/engine')

    // 20a. Backwards-compatible .com login fallback seamlessly authenticates against .ae owner account
    const legacyLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'warda@betterwaymortgages.com', password: process.env.BW_DEFAULT_STAFF_PASSWORD },
    })
    assert.equal(legacyLogin.statusCode, 200, `Legacy .com login fallback failed: ${legacyLogin.body}`)
    assert.equal(JSON.parse(legacyLogin.body).user.email.toLowerCase(), 'warda@betterwaymortgages.ae')

    // 20b. Idempotent .com -> .ae DB migration upgrades a legacy .com user row safely
    q.run(
      `INSERT INTO users(emp_code, name, email, role_id, designation, password_hash, active, created_at, updated_at)
       VALUES ('BW-LEG', 'Legacy Ops', 'legacyops@betterwaymortgages.com', ?, 'Ops', ?, 1, ?, ?)`,
      advisor.body.user.role_id,
      'scrypt$16384$8$1$dGVzdA==$dGVzdA==',
      new Date().toISOString(),
      new Date().toISOString(),
    )
    const migratedCount = migrateLegacyBwEmails()
    assert.equal(migratedCount, 1, 'migrateLegacyBwEmails must upgrade legacy .com user to .ae')
    const upgradedRow = q.get<{ email: string }>(`SELECT email FROM users WHERE emp_code = 'BW-LEG' AND deleted_at IS NULL`)
    assert.equal(upgradedRow?.email, 'legacyops@betterwaymortgages.ae')

    // 20c. Owner Staff Manager CRUD, Password Reset (revokes old sessions), Non-Owner 403, Last-Owner Guard
    const staffListRes = await app.inject({ method: 'GET', url: '/api/admin/staff', headers: ownerHeaders })
    assert.equal(staffListRes.statusCode, 200)
    const staffListBody = JSON.parse(staffListRes.body)
    assert.equal(staffListBody.domain, 'betterwaymortgages.ae')
    assert.ok(staffListBody.staff.length >= 9)

    const nonOwnerCreate = await app.inject({
      method: 'POST',
      url: '/api/admin/staff',
      headers: advisorHeaders,
      payload: { name: 'Blocked User', email: 'blocked@betterwaymortgages.ae', role: 'ADVISOR', password: 'Password2026!' },
    })
    assert.equal(nonOwnerCreate.statusCode, 403, 'Non-owner must be rejected from POST /api/admin/staff')

    const createdStaffRes = await app.inject({
      method: 'POST',
      url: '/api/admin/staff',
      headers: ownerHeaders,
      payload: {
        name: 'Senior Mortgage Advisor 3',
        email: 'advisor3@betterwaymortgages.ae',
        role: 'ADVISOR',
        title: 'Senior Mortgage Advisor',
        phone: '+971509998877',
        password: 'InitialPass!2026',
      },
    })
    assert.equal(createdStaffRes.statusCode, 201, `POST /api/admin/staff failed: ${createdStaffRes.body}`)
    const newStaffId = JSON.parse(createdStaffRes.body).id

    // Login as new staff member to get a live session token
    const newStaffLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'advisor3@betterwaymortgages.ae', password: 'InitialPass!2026' },
    })
    assert.equal(newStaffLogin.statusCode, 200)
    const oldStaffToken = JSON.parse(newStaffLogin.body).token

    // Owner edits display name, email, role, title, phone AND resets password
    const patchStaffRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/staff/${newStaffId}`,
      headers: ownerHeaders,
      payload: {
        name: 'Lead Desk Advisor',
        email: 'leaddesk@betterwaymortgages.ae',
        role: 'TEAM_MANAGER',
        title: 'Associate Team Manager',
        phone: '+971551112233',
        newPassword: 'RotatedPass!2026',
      },
    })
    assert.equal(patchStaffRes.statusCode, 200, `PATCH /api/admin/staff/:id failed: ${patchStaffRes.body}`)
    const patchedStaff = JSON.parse(patchStaffRes.body).staff
    assert.equal(patchedStaff.name, 'Lead Desk Advisor')
    assert.equal(patchedStaff.email, 'leaddesk@betterwaymortgages.ae')
    assert.equal(patchedStaff.role, 'TEAM_MANAGER')

    // Old session token MUST be immediately invalidated after password reset!
    const oldSessCheck = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${oldStaffToken}` },
    })
    assert.equal(oldSessCheck.statusCode, 401, 'Prior session must be invalidated immediately on Owner password reset')

    // Login with updated email & rotated password works and carries live DB role TEAM_MANAGER
    const rotatedLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'leaddesk@betterwaymortgages.ae', password: 'RotatedPass!2026' },
    })
    assert.equal(rotatedLogin.statusCode, 200)
    assert.equal(JSON.parse(rotatedLogin.body).user.bw_role, 'TEAM_MANAGER')

    // Owner cannot deactivate self
    const delSelfRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/staff/${owner.body.user.id}`,
      headers: ownerHeaders,
    })
    assert.equal(delSelfRes.statusCode, 400, 'Owner must not be allowed to deactivate own account')

    // Owner deactivates the test seat cleanly
    const delStaffRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/staff/${newStaffId}`,
      headers: ownerHeaders,
    })
    assert.equal(delStaffRes.statusCode, 200)
    assert.equal(JSON.parse(delStaffRes.body).active, false)

    // 20d. Google Workspace Integration: encrypted secrets, public config no-leak, OAuth start/callback & SSO policy enforcement
    const pubGwsBefore = await app.inject({ method: 'GET', url: '/api/auth/google/config' })
    assert.equal(pubGwsBefore.statusCode, 200)
    const pubGwsBeforeJson = JSON.parse(pubGwsBefore.body)
    assert.equal(pubGwsBeforeJson.enabled, false)
    assert.equal(pubGwsBeforeJson.domain, 'betterwaymortgages.ae')
    assert.equal(pubGwsBeforeJson.clientSecret, undefined)

    const putGws = await app.inject({
      method: 'PUT',
      url: '/api/integrations/google-workspace',
      headers: ownerHeaders,
      payload: {
        domain: 'betterwaymortgages.ae',
        clientId: '9988776655-test.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-super-secret-value-2026',
        adminEmail: 'warda@betterwaymortgages.ae',
        ssoEnabled: true,
        gmailEnabled: true,
        calendarEnabled: true,
        directorySyncEnabled: true,
      },
    })
    assert.equal(putGws.statusCode, 200, `PUT /api/integrations/google-workspace failed: ${putGws.body}`)
    const savedGws = JSON.parse(putGws.body).config
    assert.equal(savedGws.clientSecret, MASK, 'Google clientSecret must be masked in API responses')
    assert.equal(savedGws.hasClientSecret, true)
    assert.equal(savedGws.callbackUrl, 'https://os.betterwaymortgages.ae/api/auth/google/callback')

    // Verify clientSecret is encrypted at rest in DB settings table
    const rawDbSecret = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = 'gws_client_secret'`)
    assert.ok(rawDbSecret?.value.includes('enc:v1:'), 'gws_client_secret must be AES-256-GCM encrypted in DB')
    assert.equal(rawDbSecret?.value.includes('GOCSPX-super-secret-value-2026'), false)

    const pubGwsAfter = await app.inject({ method: 'GET', url: '/api/auth/google/config' })
    assert.equal(JSON.parse(pubGwsAfter.body).enabled, true)
    assert.equal(JSON.parse(pubGwsAfter.body).clientSecret, undefined)

    // OAuth /start redirects to accounts.google.com with hd=betterwaymortgages.ae and sets HttpOnly state cookie
    const startRes = await app.inject({ method: 'GET', url: '/api/auth/google/start' })
    assert.equal(startRes.statusCode, 302)
    const loc = String(startRes.headers.location || '')
    assert.ok(loc.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'))
    assert.ok(loc.includes('hd=betterwaymortgages.ae'))
    assert.ok(String(startRes.headers['set-cookie'] || '').includes('bw_gws_state='))

    // OAuth /callback rejects missing/invalid state cookie
    const badCb = await app.inject({
      method: 'GET',
      url: '/api/auth/google/callback?code=fake&state=wrong',
      headers: { accept: 'application/json' },
    })
    assert.equal(badCb.statusCode, 400)
    assert.equal(JSON.parse(badCb.body).code, 'gws_invalid_state')

    // Strict SSO profile policy enforcement: email_verified === true + domain === betterwaymortgages.ae + active DB staff
    const unverifiedCheck = validateGoogleSsoProfile({
      email: 'warda@betterwaymortgages.ae',
      email_verified: false,
      hd: 'betterwaymortgages.ae',
    })
    assert.equal(unverifiedCheck.ok, false)
    assert.equal(unverifiedCheck.code, 'unverified_email')

    const wrongDomainCheck = validateGoogleSsoProfile({
      email: 'warda@gmail.com',
      email_verified: true,
      hd: 'gmail.com',
    })
    assert.equal(wrongDomainCheck.ok, false)
    assert.equal(wrongDomainCheck.code, 'domain_mismatch')

    const missingStaffCheck = validateGoogleSsoProfile({
      email: 'ghost@betterwaymortgages.ae',
      email_verified: true,
      hd: 'betterwaymortgages.ae',
    })
    assert.equal(missingStaffCheck.ok, false)
    assert.equal(missingStaffCheck.code, 'account_not_found')

    const deactivatedStaffCheck = validateGoogleSsoProfile({
      email: 'leaddesk@betterwaymortgages.ae',
      email_verified: true,
      hd: 'betterwaymortgages.ae',
    })
    assert.equal(deactivatedStaffCheck.ok, false)
    assert.equal(deactivatedStaffCheck.code, 'account_not_found')

    const validSsoCheck = validateGoogleSsoProfile({
      email: 'warda@betterwaymortgages.ae',
      email_verified: true,
      hd: 'betterwaymortgages.ae',
    })
    assert.equal(validSsoCheck.ok, true)
    assert.equal(validSsoCheck.user.isOwner, true)

    // Directory sync returns clean DWD setup guidance when service account JSON is not uploaded
    const syncDirRes = await app.inject({
      method: 'POST',
      url: '/api/integrations/google-workspace/sync-directory',
      headers: ownerHeaders,
    })
    assert.equal(syncDirRes.statusCode, 200)
    assert.equal(JSON.parse(syncDirRes.body).setupRequired, true)

    await app.close()
  })

  console.log('ALL BETTERWAY MORTGAGE API SMOKE TESTS PASSED!')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
