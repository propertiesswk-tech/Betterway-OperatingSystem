// Pipeline CTO statements and the bank forms library, through the API, with the bank websites mocked.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySmokePass2026!'
process.env.BW_SESSION_SECRET = 'bw-smoke-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-cto-forms-'))
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { mortgagePdfLinks, runBankFormsCheck, setBankFetchForTests, BANK_FORM_SEED } = await import('../src/server/routes/bank-forms')

setLocalStorageRootForTests(uploadsDir)
const testDb = isPg ? openPg(`bw_test_ctoforms_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'db.sqlite'))

// Mock bank websites.
let cbdPdf = Buffer.from('%PDF-1.4 cbd form v1')
const eiPage = `<a href="/-/media/ei/pdfs/Personal-Banking/hf_ast_form.pdf">HF</a> <a href="/x/card_form.pdf">Card</a> <a href="/x/auto_murabaha_form.pdf">Auto</a>`
setBankFetchForTests(async url => {
  const pdf = (b: Buffer) => new Response(new Uint8Array(b), { status: 200, headers: { 'content-type': 'application/pdf' } })
  if (url.includes('cbd.ae')) return pdf(cbdPdf)
  if (url.endsWith('personal-banking-forms')) return new Response(eiPage, { status: 200, headers: { 'content-type': 'text/html' } })
  if (url.includes('hf_ast_form.pdf')) return pdf(Buffer.from('%PDF-1.4 ei hf form'))
  return new Response('nope', { status: 404 })
})

try {
  assert.deepEqual(mortgagePdfLinks(eiPage, 'https://www.emiratesislamic.ae/en/a'), ['https://www.emiratesislamic.ae/-/media/ei/pdfs/Personal-Banking/hf_ast_form.pdf'])

  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'warda@betterwaymortgages.ae', password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
    assert.equal(login.statusCode, 200, login.body)
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] as any).map(l => l.split(';')[0]!).find(l => l.startsWith(`${COOKIE}=`))!
    const headers = { cookie, 'x-bw-client': 'web' }

    // CTO: paste a statement on a case, correct it, see the pipeline status.
    const created = await app.inject({ method: 'POST', url: '/api/e/mortgage_cases', headers, payload: { client_name: 'CTO Client', property_value_aed: 2000000, loan_amount_aed: 1500000, stage: '04_COLLECT_PAPERS' } })
    assert.equal(created.statusCode, 201, created.body)
    const caseId = JSON.parse(created.body).id
    const text = [
      'Opening Balance 10,000.00',
      '01/01/2026 SALARY ACME LLC 25,000.00 35,000.00',
      '05/01/2026 TRANSFER FROM OWN ACCOUNT 5,000.00 40,000.00',
      '15/02/2026 SALARY ACME LLC 25,000.00 65,000.00',
      '20/02/2026 RENT 20,000.00 45,000.00',
    ].join('\n')
    const pasted = await app.inject({ method: 'POST', url: `/api/pipeline/cases/${caseId}/statements/text`, headers, payload: { text, bankName: 'ENBD' } })
    assert.equal(pasted.statusCode, 201, pasted.body)
    const st = JSON.parse(pasted.body).statement
    assert.equal(st.transactions.length, 4)
    assert.equal(st.transactions.find((t: any) => /OWN ACCOUNT/.test(t.description)).excluded, true, 'own transfer left out of CTO')
    assert.equal(st.summary.avgMonthlyCredits, 25000)

    const corrected = st.transactions.map((t: any) => (/OWN ACCOUNT/.test(t.description) ? { ...t, excluded: false } : t))
    const put = await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${st.id}`, headers, payload: { transactions: corrected } })
    assert.equal(put.statusCode, 200, put.body)
    assert.equal(JSON.parse(put.body).statement.summary.avgMonthlyCredits, 27500)

    const status = JSON.parse((await app.inject({ method: 'GET', url: '/api/pipeline/cto-status', headers })).body)
    assert.equal(status.cases[caseId].statements, 1)
    assert.equal(status.cases[caseId].avgMonthlyCreditsAed, 27500)

    // The statements are matched against the case and the enquiry it came from, with amounts in dirhams.
    const leadRes = await app.inject({
      method: 'POST',
      url: '/api/e/leads',
      headers,
      payload: { company: 'CTO Client', phone: '+971500000009', monthly_income_aed: 25000, employer_name: 'Acme LLC', salary_bank: 'ENBD', personal_loan_emi_aed: 1000, credit_card_limits_aed: 20000 },
    })
    assert.equal(leadRes.statusCode, 201, leadRes.body)
    const leadId = JSON.parse(leadRes.body).id
    assert.equal((await app.inject({ method: 'PATCH', url: `/api/e/mortgage_cases/${caseId}`, headers, payload: { lead_id: leadId } })).statusCode, 200)
    const listed = JSON.parse((await app.inject({ method: 'GET', url: `/api/pipeline/cases/${caseId}/statements`, headers })).body)
    assert.deepEqual(
      {
        income: listed.requirements.declaredIncomeAed,
        loan: listed.requirements.loanAmountAed,
        property: listed.requirements.propertyValueAed,
        emis: listed.requirements.declaredEmisAed,
        cards: listed.requirements.creditCardLimitsAed,
        employer: listed.requirements.employerName,
      },
      { income: 25000, loan: 1500000, property: 2000000, emis: 1000, cards: 20000, employer: 'Acme LLC' },
    )
    assert.equal(listed.statements[0].holder, 'not_found', 'pasted lines carry no account holder name')
    const matched = JSON.parse((await app.inject({ method: 'GET', url: '/api/pipeline/cto-status', headers })).body).cases[caseId]
    assert.ok(matched.requirementsFailedLabels.includes('Months covered'), 'two months is short of six')
    assert.equal(matched.requirementsFailed, matched.requirementsFailedLabels.length)
    assert.ok(matched.requirementsToCheck >= 1)

    // The client's figures, corrected for this case: only what differs from the enquiry is kept.
    const inputsUrl = `/api/pipeline/cases/${caseId}/statement-inputs`
    const savedIn = await app.inject({ method: 'PUT', url: inputsUrl, headers, payload: { inputs: { declaredIncomeAed: 30000, employerName: 'Acme LLC', employmentProfile: 'salaried' } } })
    assert.equal(savedIn.statusCode, 200, savedIn.body)
    const si = JSON.parse(savedIn.body)
    assert.deepEqual(si.inputs, { declaredIncomeAed: 30000 }, 'the employer and profile are the same as the enquiry: not kept')
    assert.equal(si.requirements.declaredIncomeAed, 30000)
    assert.equal(si.requirementsBase.declaredIncomeAed, 25000, 'the enquiry is not changed')
    const relisted = JSON.parse((await app.inject({ method: 'GET', url: `/api/pipeline/cases/${caseId}/statements`, headers })).body)
    assert.equal(relisted.requirements.declaredIncomeAed, 30000)
    assert.ok(relisted.inputsUpdatedAt)
    assert.equal((await app.inject({ method: 'PUT', url: inputsUrl, headers, payload: { inputs: { declaredIncomeAed: -5 } } })).statusCode, 400)
    assert.equal((await app.inject({ method: 'PUT', url: inputsUrl, headers, payload: { inputs: { employmentProfile: 'pilot' } } })).statusCode, 400)
    // Self-employed: the averages use 12 months and the turnover test replaces the salary checks.
    const se = JSON.parse((await app.inject({ method: 'PUT', url: inputsUrl, headers, payload: { inputs: { declaredIncomeAed: 30000, employmentProfile: 'self_employed_full' } } })).body)
    assert.equal(se.requirements.employmentProfile, 'self_employed_full')
    const seStatus = JSON.parse((await app.inject({ method: 'GET', url: '/api/pipeline/cto-status', headers })).body).cases[caseId]
    assert.ok(seStatus.requirementsFailedLabels.includes('Months covered'))
    const back = JSON.parse((await app.inject({ method: 'PUT', url: inputsUrl, headers, payload: { inputs: {} } })).body)
    assert.deepEqual(back.inputs, {})
    assert.equal(back.requirements.declaredIncomeAed, 25000)
    assert.equal(q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM statement_case_inputs WHERE case_id = ?`, caseId)!.n, 0)

    // The statement period: assumed from the lines (no period printed), corrected, then back.
    const s0 = relisted.statements[0]
    assert.deepEqual(s0.period, { from: '2026-01-01', to: '2026-02-28' })
    assert.equal(s0.periodSource, 'assumed')
    // Ends on 20 Feb: February becomes a part month and drops out of the average (January alone: 30,000).
    const per = await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${s0.id}`, headers, payload: { period: { from: '2026-01-01', to: '2026-02-20' } } })
    assert.equal(per.statusCode, 200, per.body)
    const ps = JSON.parse(per.body).statement
    assert.equal(ps.periodSource, 'edited')
    assert.deepEqual(ps.period, { from: '2026-01-01', to: '2026-02-20' })
    assert.equal(ps.summary.averageMonths, 1)
    assert.equal(ps.summary.avgMonthlyCredits, 30000)
    // A period that starts after the first line is widened back to it (and says so).
    const wide = JSON.parse((await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${s0.id}`, headers, payload: { period: { from: '2026-01-15', to: '2026-02-28' } } })).body).statement
    assert.equal(wide.summary.periodFrom, '2026-01-01')
    assert.equal(wide.summary.averageMonths, 2)
    assert.equal((await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${s0.id}`, headers, payload: { period: { from: '2026-03-01', to: '2026-02-01' } } })).statusCode, 400)
    const reset = JSON.parse((await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${s0.id}`, headers, payload: { period: null } })).body).statement
    assert.equal(reset.periodSource, 'assumed')
    assert.equal(reset.summary.avgMonthlyCredits, 27500)

    // Lines added, removed and typed; unknown flags are dropped; amounts kept to the fils.
    const lines = reset.transactions.filter((t: any) => !/RENT/.test(t.description))
    lines.push({ id: 'n1', date: '2026-02-25', description: 'BONUS', credit: 1000.005, debit: 0, balance: null, flags: ['salary', 'reviewed', 'made_up'], excluded: false })
    const edited = JSON.parse((await app.inject({ method: 'PUT', url: `/api/pipeline/statements/${s0.id}`, headers, payload: { transactions: lines } })).body).statement
    assert.equal(edited.transactions.length, 4)
    const bonus = edited.transactions.find((t: any) => t.id === 'n1')
    assert.deepEqual(bonus.flags, ['salary', 'reviewed'])
    assert.equal(bonus.credit, 1000.01)
    assert.equal(edited.summary.avgMonthlyCredits, 28000.01) // (30,000 + 26,000.01) ÷ 2, own transfer counted
    const pasted2 = JSON.parse(
      (await app.inject({ method: 'POST', url: `/api/pipeline/cases/${caseId}/statements/text`, headers, payload: { text: `Statement period 01/12/2025 to 31/03/2026\n${text}`, bankName: 'ADCB' } })).body,
    ).statement
    assert.equal(pasted2.periodSource, 'statement')
    assert.deepEqual(pasted2.period, { from: '2025-12-01', to: '2026-03-31' })
    assert.equal(pasted2.summary.averageMonths, 4, 'December to March, including the two months with no lines')
    assert.equal(pasted2.summary.avgMonthlyCredits, 12500)
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/pipeline/statements/${pasted2.id}`, headers })).statusCode, 200)

    // Eligibility & Bank Offers fills from a reference: dirhams, not the fils they are stored in.
    const leadNo = JSON.parse((await app.inject({ method: 'GET', url: `/api/e/leads/${leadId}`, headers })).body).lead_no
    const ref = JSON.parse((await app.inject({ method: 'GET', url: `/api/v1/permanent-ref/${encodeURIComponent(leadNo)}`, headers })).body)
    assert.equal(ref.lead.monthly_income_aed, 25000)
    assert.equal(ref.mortgageCase.loan_amount_aed, 1500000)
    assert.equal(ref.mortgageCase.property_value_aed, 2000000)

    // Bank forms: first check downloads, second finds no change, a changed file becomes version 2.
    let r = await runBankFormsCheck()
    assert.equal(r.updated, 2, JSON.stringify(r))
    r = await runBankFormsCheck()
    assert.equal(r.updated, 0)
    cbdPdf = Buffer.from('%PDF-1.4 cbd form v2')
    r = await runBankFormsCheck()
    assert.equal(r.updated, 1)
    const list = JSON.parse((await app.inject({ method: 'GET', url: '/api/bank-forms', headers })).body)
    const cbd = list.forms.find((f: any) => f.bankCode === 'cbd')
    assert.equal(cbd.version, 2)
    assert.equal(cbd.checkStatus, 'updated')
    assert.ok(BANK_FORM_SEED.length >= 8)
    assert.equal(list.forms.filter((f: any) => f.bankCode === 'emirates-islamic').length, 1, 'only the home finance PDF on the page')
    // Banks whose site refuses the download show a failed check, not a crash.
    assert.equal(list.forms.find((f: any) => f.bankCode === 'adcb').checkStatus, 'error')
    const file = await app.inject({ method: 'GET', url: `/api/bank-forms/${cbd.id}/file?version=1`, headers })
    assert.equal(file.body, '%PDF-1.4 cbd form v1')

    // A removed form is not brought back by the daily check.
    await app.inject({ method: 'DELETE', url: `/api/bank-forms/${cbd.id}`, headers })
    await runBankFormsCheck()
    assert.equal(q.get<{ deleted_at: string | null }>(`SELECT deleted_at FROM bank_forms WHERE id = ?`, cbd.id)!.deleted_at != null, true)

    // A new version query on the same file updates the tracked form instead of adding a second one.
    const { addTrackedForTest } = await import('../src/server/routes/bank-forms')
    const a = addTrackedForTest('dib', 'DIB', 'https://www.dib.ae/docs/f.pdf?sfvrsn=1', '', null)
    const b = addTrackedForTest('dib', 'DIB', 'https://www.dib.ae/docs/f.pdf?sfvrsn=2', '', null)
    assert.equal(a, b)
    assert.equal(q.get<{ source_url: string }>(`SELECT source_url FROM bank_forms WHERE id = ?`, a)!.source_url, 'https://www.dib.ae/docs/f.pdf?sfvrsn=2')

    // Track a forms page by hand; refuse internal addresses.
    const bad = await app.inject({ method: 'POST', url: '/api/bank-forms/track', headers, payload: { bankCode: 'x', url: 'http://127.0.0.1/a.pdf' } })
    assert.equal(bad.statusCode, 400)
    for (const url of ['https://127.0.0.1/a.pdf', 'https://[::1]/a.pdf', 'https://169.254.169.254/latest/meta-data', 'https://2130706433/a.pdf', 'http://www.cbd.ae/a.pdf']) {
      const r = await app.inject({ method: 'POST', url: '/api/bank-forms/track', headers, payload: { bankCode: 'x', url } })
      assert.equal(r.statusCode, 400, `${url} must be refused`)
    }

    await app.close()
  })
  console.log('cto-and-bank-forms-api: all checks passed')
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
