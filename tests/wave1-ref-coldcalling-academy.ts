import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayWave1Test2026!'
process.env.BW_SESSION_SECRET = 'bw-wave1-session-secret-2026'
process.env.BW_BANK_MAIL_WEBHOOK_SECRET = 'bw-wave1-bank-mail-secret-2026'

const ROOT = path.resolve(import.meta.dirname, '..')
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-wave1-'))
const dbPath = path.join(tmpDir, 'wave1.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const {
  PERMANENT_REF_REGEX,
  extractPermanentRef,
  generatePermanentRef,
  isPermanentRef,
  normalizePermanentRef,
} = await import('../src/shared/permanent-ref')
const { SALES_CLASS_LESSONS, MORTGAGE_ACADEMY_LIBRARY, CAPSTONE_EXAM_QUESTIONS, FREE_CERTIFIED_COURSES } = await import(
  '../src/shared/academy'
)
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { validateMeta } = await import('../src/shared/entities')

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_wave1_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

function extractCookie(res: { headers: Record<string, any> }, name: string): string {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  for (const line of list) {
    const first = line.split(';')[0] ?? ''
    if (first.startsWith(`${name}=`)) return first
  }
  return ''
}

try {
  // -------------------------------------------------------------------------
  // 1. Unit tests for src/shared/permanent-ref.ts
  // -------------------------------------------------------------------------
  const minted = generatePermanentRef(2026)
  assert.match(minted, /^BW-REF-2026-[A-Z0-9]{6}$/, `Minted ref must match BW-REF-2026-XXXXXX, got ${minted}`)
  assert.equal(isPermanentRef(minted), true)
  assert.equal(isPermanentRef('BW-LGN-2026-AB12CD'), true)
  assert.equal(isPermanentRef('BW-LD-2600001'), false)
  assert.equal(normalizePermanentRef('  bw-ref-2026-ab12cd  '), 'BW-REF-2026-AB12CD')
  assert.equal(extractPermanentRef('Re: Bank AIP issued for bw-ref-2026-9x8y7z today'), 'BW-REF-2026-9X8Y7Z')
  assert.equal(extractPermanentRef('Legacy case BW-LGN-2026-0042 update'), 'BW-LGN-2026-0042')
  assert.ok(PERMANENT_REF_REGEX.test('Case BW-REF-2026-ABCD12'))

  // -------------------------------------------------------------------------
  // 2. Academy Zero-404 Asset Verification (Videos, Posters, Library PPTX/PDF)
  // -------------------------------------------------------------------------
  assert.equal(SALES_CLASS_LESSONS.length, 6, 'Must have exactly 6 HD video masterclasses')
  assert.equal(CAPSTONE_EXAM_QUESTIONS.length, 12, 'Capstone exam must have 12 questions')
  assert.equal(FREE_CERTIFIED_COURSES.length, 18, 'Must have 18 free certified courses')

  for (const lesson of SALES_CLASS_LESSONS) {
    const videoFile = path.join(ROOT, 'public', lesson.videoUrl.replace(/^\//, ''))
    const posterFile = path.join(ROOT, 'public', lesson.posterUrl.replace(/^\//, ''))
    assert.ok(fs.existsSync(videoFile), `Missing Academy video file: ${lesson.videoUrl}`)
    assert.ok(fs.existsSync(posterFile), `Missing Academy poster file: ${lesson.posterUrl}`)
  }

  const expectedLibraryFiles = [
    ...MORTGAGE_ACADEMY_LIBRARY.decks.map(d => `/academy/library/${d.id}.pptx`),
    ...MORTGAGE_ACADEMY_LIBRARY.books.map(b => `/academy/library/${b.id}.pdf`),
    '/academy/library/client-phrasebook.pdf',
  ]
  assert.equal(expectedLibraryFiles.length, 11, 'Expected 11 real corporate library files (7 PPTX + 4 PDF)')
  for (const relUrl of expectedLibraryFiles) {
    const abs = path.join(ROOT, 'public', relUrl.replace(/^\//, ''))
    assert.ok(fs.existsSync(abs), `Missing Academy library file: ${relUrl}`)
    assert.ok(fs.statSync(abs).size > 1000, `Library file appears empty: ${relUrl}`)
  }

  const academyPageSrc = fs.readFileSync(path.join(ROOT, 'src', 'web', 'pages', 'bw', 'AcademyPage.tsx'), 'utf8')
  assert.ok(!academyPageSrc.includes('/academy/videos/lesson-01.mp4'), 'AcademyPage must NOT reference broken 404 lesson-01.mp4')
  assert.ok(!academyPageSrc.includes('text/markdown'), 'AcademyPage must NOT generate fake .md blob downloads')
  const assetMatches = academyPageSrc.match(/\/academy\/(?:videos|posters|library)\/[a-zA-Z0-9._-]+/g) ?? []
  for (const m of assetMatches) {
    const abs = path.join(ROOT, 'public', m.replace(/^\//, ''))
    assert.ok(fs.existsSync(abs), `Broken asset reference in AcademyPage.tsx: ${m}`)
  }

  // -------------------------------------------------------------------------
  // 3. Full End-to-End Integration: Cold Calling -> Permanent Ref -> Mortgage Application -> Webhook -> Portal -> Timeline
  // -------------------------------------------------------------------------
  await runInDb(testDb, async () => {
    assert.deepEqual(validateMeta(), [], 'validateMeta() must pass with zero errors')
    syncSchema()
    await seedReference()

    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'manager@betterwaymortgages.ae', password },
    })
    assert.equal(loginRes.statusCode, 200)
    const staffCookie = extractCookie(loginRes, COOKIE)
    const headers = { cookie: staffCookie, 'x-bw-client': 'web', 'content-type': 'application/json' }

    // 3a. Bulk import with duplicate skipping
    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/v1/cold-calling/bulk',
      headers,
      payload: JSON.stringify({
        listName: 'Dubai Hills Q2 Buyout',
        rawText: [
          'phone,name,salary,remarks',
          '+971 50 777 1101, Khalid Al Suwaidi, 55000, Villa buyout ENBD to DIB',
          '0507771101, Khalid Duplicate, 55000, Should be skipped',
          '+971 55 888 2202, Priya Nair, 42000, First home ready apartment',
          '+971 52 999 3303, Elena Volkova, 68000, Marina penthouse refinance',
        ].join('\n'),
      }),
    })
    assert.equal(bulkRes.statusCode, 201, `Bulk import failed: ${bulkRes.body}`)
    const bulkJson = bulkRes.json()
    assert.equal(bulkJson.imported, 3, 'Should import 3 unique prospects')
    assert.equal(bulkJson.skippedDuplicates, 1, 'Should skip 1 duplicate number')
    assert.equal(bulkJson.total, 4, 'Should parse 4 data lines')

    const khalidRow = bulkJson.rows.find((r: any) => r.full_name.includes('Khalid'))
    assert.ok(khalidRow, 'Khalid row must be returned')

    // 3b. Duplicate single-add must fail with 409
    const dupSingle = await app.inject({
      method: 'POST',
      url: '/api/v1/cold-calling',
      headers,
      payload: JSON.stringify({ phone: '0507771101', full_name: 'Duplicate Test' }),
    })
    assert.equal(dupSingle.statusCode, 409, 'Duplicate phone on single-add must return 409')

    // 3c. Inline remarks + overdue callback + log-call
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cold-calling/${khalidRow.id}`,
      headers,
      payload: JSON.stringify({
        particular_remarks: 'Interested in 3.89% 3yr fixed Islamic buyout — call back after salary credit',
        status: 'callback',
        callback_at: '2025-01-15T10:00:00',
        callback_condition: 'After salary credit',
        callback_notes: 'Send 3-bank comparison PDF',
      }),
    })
    assert.equal(patchRes.statusCode, 200)
    assert.equal(patchRes.json().row.is_overdue, true, 'Past callback_at must flag is_overdue=true')

    const logCallRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cold-calling/${khalidRow.id}/log-call`,
      headers,
      payload: JSON.stringify({ status: 'interested' }),
    })
    assert.equal(logCallRes.statusCode, 200)
    assert.equal(logCallRes.json().row.attempt_count, 1, 'log-call must increment attempt_count to 1')
    assert.ok(logCallRes.json().row.last_called_at, 'log-call must set last_called_at')

    // Verify overdue & list filter on GET
    const overdueList = await app.inject({
      method: 'GET',
      url: '/api/v1/cold-calling?view=overdue&listName=Dubai%20Hills%20Q2%20Buyout',
      headers,
    })
    assert.equal(overdueList.statusCode, 200)
    assert.equal(overdueList.json().summary.overdueCallbacks, 1)
    assert.equal(overdueList.json().rows.length, 1)

    // 3d. Convert Cold Call -> Lead (mints permanent BW-REF-YYYY-XXXXXX)
    const convRes = await app.inject({
      method: 'POST',
      url: `/api/v1/cold-calling/${khalidRow.id}/convert`,
      headers,
      payload: JSON.stringify({
        email: 'khalid.suwaidi@example.ae',
        property_value_aed: 4_000_000,
        loan_amount_aed: 3_000_000,
        target_community: 'Dubai Hills Estate',
      }),
    })
    assert.equal(convRes.statusCode, 201, `Convert failed: ${convRes.body}`)
    const convJson = convRes.json()
    const permanentRef: string = convJson.permanentRef
    const leadId: number = convJson.leadId
    assert.match(permanentRef, /^BW-REF-\d{4}-[A-Z0-9]{6}$/, `Converted ref must be BW-REF-YYYY-XXXXXX, got ${permanentRef}`)
    assert.equal(convJson.coldCall.status, 'converted')
    assert.equal(convJson.coldCall.permanent_ref, permanentRef)
    assert.equal(convJson.coldCall.converted_lead_id, leadId)

    const dbLead = q.get<any>(`SELECT * FROM leads WHERE id = ?`, leadId)
    assert.equal(dbLead.lead_no, permanentRef, 'leads.lead_no must equal minted permanentRef')
    assert.equal(dbLead.permanent_ref, permanentRef, 'leads.permanent_ref must equal minted permanentRef')

    // 3e. Direct Lead creation via /api/e/leads also mints BW-REF-YYYY-XXXXXX
    const directLeadRes = await app.inject({
      method: 'POST',
      url: '/api/e/leads',
      headers,
      payload: JSON.stringify({
        company: 'Direct Walk-In Client',
        phone: '+971 50 444 9988',
        source: 'Walk-in',
      }),
    })
    assert.equal(directLeadRes.statusCode, 201)
    assert.match(directLeadRes.json().lead_no, /^BW-REF-\d{4}-[A-Z0-9]{6}$/, 'Direct lead must mint BW-REF-YYYY-XXXXXX')

    // 3f. 3-Bank Proposal carries the exact permanentRef
    const propRes = await app.inject({
      method: 'POST',
      url: '/api/mortgage-desk/proposal',
      headers,
      payload: JSON.stringify({
        clientName: 'Khalid Al Suwaidi',
        leadRef: permanentRef,
        leadId,
        propertyValueAed: 4_000_000,
        residency: 'UAE National',
        employment: 'Salaried',
        transactionType: 'Buyout',
        firstProperty: true,
        options: [
          { bankCode: 'ENBD', loanProfile: 'STL', financePct: 75, tenureMonths: 300 },
          { bankCode: 'DIB', loanProfile: 'STL', financePct: 75, tenureMonths: 300 },
          { bankCode: 'ADIB', loanProfile: 'STL', financePct: 75, tenureMonths: 300 },
        ],
      }),
    })
    assert.equal(propRes.statusCode, 200, `Proposal failed: ${propRes.body}`)
    assert.equal(propRes.json().leadRef, permanentRef, 'Saved proposal must preserve permanentRef')

    // 3g. Create Mortgage Application with sourceLeadId -> MUST preserve EXACT permanentRef (NOT overwrite with BW-LGN-*)
    const clRes = await app.inject({
      method: 'POST',
      url: '/api/v1/case-logins',
      headers,
      payload: JSON.stringify({
        sourceLeadId: leadId,
        propertyDetails: {
          emirate: 'Dubai',
          community: 'Dubai Hills Estate',
          propertyType: 'Villa',
          transactionType: 'Buy-Out (Refinance)',
          propertyValueAed: 4_000_000,
          requestedLoanAed: 3_000_000,
          preferredBanks: ['Dubai Islamic Bank'],
        },
        mainApplicant: {
          fullName: 'Khalid Al Suwaidi',
          workEmail: 'khalid.suwaidi@example.ae',
          phone: '+971 50 777 1101',
          residency: 'uae_national',
          employmentType: 'salaried',
          monthlyIncomeAed: 55_000,
        },
      }),
    })
    assert.equal(clRes.statusCode, 201, `Mortgage Application failed: ${clRes.body}`)
    const clJson = clRes.json()
    assert.equal(
      clJson.caseLogin.refId,
      permanentRef,
      `Mortgage Application refId must preserve EXACT ${permanentRef}, got ${clJson.caseLogin.refId}`,
    )
    const tempPassword: string = clJson.tempPassword
    assert.ok(tempPassword, 'Must issue one-time temp password for Client Portal')

    // Verify 12-step mortgage_cases synced with EXACT same permanentRef
    const syncedMc = q.get<any>(`SELECT * FROM mortgage_cases WHERE case_no = ? AND deleted_at IS NULL`, permanentRef)
    assert.ok(syncedMc, `mortgage_cases must auto-sync with case_no = ${permanentRef}`)
    assert.equal(syncedMc.permanent_ref, permanentRef)

    // 3h. Downstream valuation auto-inherits permanentRef from mortgage_case_id
    const firstBankId = q.val<number>(`SELECT id FROM banks WHERE deleted_at IS NULL LIMIT 1`)
    assert.ok(firstBankId, 'Seeded banks required')
    const valRes = await app.inject({
      method: 'POST',
      url: '/api/mortgage-desk/valuations',
      headers,
      payload: JSON.stringify({
        mortgage_case_id: syncedMc.id,
        bank_id: firstBankId,
        valuation_company: 'Cavendish Maxwell',
        fee_aed: 3150,
        valued_amount_aed: 4_050_000,
        status: 'Scheduled',
      }),
    })
    assert.equal(valRes.statusCode, 201, `Valuation failed: ${valRes.body}`)
    assert.equal(valRes.json().row.permanent_ref, permanentRef, 'Valuation must inherit permanentRef from mortgage case')

    // 3i. Bank Mail Webhook matches BW-REF-YYYY-XXXXXX from subject/body alone!
    const mailRes = await app.inject({
      method: 'POST',
      url: '/api/v1/case-logins/bank-mail-webhook',
      headers: {
        'content-type': 'application/json',
        'x-webhook-secret': process.env.BW_BANK_MAIL_WEBHOOK_SECRET!,
      },
      payload: JSON.stringify({
        bankName: 'Dubai Islamic Bank',
        fromEmail: 'underwriting@dib.ae',
        subject: `Pre-Approval (AIP) Issued — File ${permanentRef}`,
        body: `Dear Betterway Team, AIP is approved for ${permanentRef}. Please schedule panel valuation.`,
        messageId: 'dib-aip-wave1-001',
      }),
    })
    assert.equal(mailRes.statusCode, 201, `Bank mail webhook failed: ${mailRes.body}`)
    assert.equal(mailRes.json().caseRefId, permanentRef)
    assert.equal(mailRes.json().pipelineStage, '06_PRE_APPROVAL')

    // 3j. Client Portal accepts BW-REF-YYYY-XXXXXX seamlessly
    const portalAuthRes = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/auth',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ refId: permanentRef, password: tempPassword }),
    })
    assert.equal(portalAuthRes.statusCode, 200, `Client portal auth with BW-REF failed: ${portalAuthRes.body}`)
    assert.equal(portalAuthRes.json().application.refId, permanentRef)
    const portalCookie = extractCookie(portalAuthRes, 'bw_client_portal_session')
    assert.ok(portalCookie, 'Portal auth must set bw_client_portal_session cookie')

    const portalMeRes = await app.inject({
      method: 'GET',
      url: `/api/v1/portal/me?refId=${encodeURIComponent(permanentRef)}`,
      headers: { cookie: portalCookie },
    })
    assert.equal(portalMeRes.statusCode, 200)
    assert.equal(portalMeRes.json().application.refId, permanentRef)

    // 3k. Unified cross-module timeline endpoint `/api/v1/permanent-ref/:ref`
    const timelineRes = await app.inject({
      method: 'GET',
      url: `/api/v1/permanent-ref/${encodeURIComponent(permanentRef)}`,
      headers,
    })
    assert.equal(timelineRes.statusCode, 200, `Timeline endpoint failed: ${timelineRes.body}`)
    const tl = timelineRes.json()
    assert.equal(tl.found, true)
    assert.equal(tl.permanentRef, permanentRef)
    assert.equal(tl.coldCall?.id, khalidRow.id)
    assert.equal(tl.lead?.id, leadId)
    assert.ok(tl.proposals.length >= 1, 'Timeline must include linked 3-bank proposal')
    assert.equal(tl.caseLogin?.refId, permanentRef)
    assert.equal(tl.mortgageCase?.case_no, permanentRef)
    assert.ok(tl.valuations.length >= 1, 'Timeline must include linked valuation')
    assert.ok(tl.events.length >= 6, `Timeline must contain >= 6 chronological events, got ${tl.events.length}`)

    await app.close()
  })

  console.log('PASS: Wave 1 Permanent BW-REF chain, Cold Calling Desk & Zero-404 Academy verified cleanly!')
} finally {
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
