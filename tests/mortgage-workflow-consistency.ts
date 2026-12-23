/**
 * Regression suite for the Dubai mortgage flow:
 *  1. Proposal fee model: every upfront line adds up, transaction type decides DLD/agency/settlement,
 *     processing and valuation fees stay separate and follow edited numbers, exact loan is kept.
 *  2. Eligibility cash needed = proposal upfront cash for the same bank and fees; the pass/fail
 *     checklist and recommendations agree with the verdict and carry the exact figures.
 *  3. Bank reply reading: declines, negated/future wording, rejected documents.
 *  4. Case workflow: coordinator on every case, per-case notifications, one record per bank
 *     (name alias or sender domain), non-regressing bank status with timeline, bank document
 *     requests closed by uploads, coordinator hand-over and SLA reminders.
 *  5. Live alerts: tasks given by the owner or a colleague, reassignment, completion, owner notes
 *     and owner decisions reach the right person on the live stream; only allowed people edit tasks.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayWorkflowTest2026!'
process.env.BW_SESSION_SECRET = 'bw-workflow-session-secret-2026'
process.env.BW_BANK_MAIL_WEBHOOK_SECRET = 'bw-workflow-bank-mail-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-workflow-'))
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { calculateProposal, bankOptionDefaults, DEFAULT_FEES, maxLtvPct } = await import('../src/shared/mortgage/proposal-sheet')
const { evaluateBanks, buildEligibilitySummary, buildEligibilityAssessment } = await import('../src/shared/mortgage/eligibility')
const { analyzeBankMailDeterministic } = await import('../src/server/domain/case-logins')
const { canonicalBankKey, applyBankStatus, docMatchesRequest, runCaseLoginSlaSweep } = await import(
  '../src/server/domain/case-workflow'
)
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { liveScope } = await import('../src/server/notify')
const { setSettings } = await import('../src/server/settings')
const { stageEvidenceGaps } = await import('../src/server/domain/case-workflow')

setLocalStorageRootForTests(uploadsDir)
const testDb = isPg ? openPg(`bw_test_workflow_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'wf.db'))

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100

function proposalFor(transactionType: any, feesPatch: Record<string, unknown> = {}, optionPatch: Record<string, unknown> = {}) {
  const base = bankOptionDefaults('ENBD', 'STL', 80, 300)
  return calculateProposal({
    propertyValueAed: 3_000_000,
    residency: 'UAE Resident (Expat)',
    employment: 'Salaried',
    transactionType,
    firstProperty: true,
    fees: { ...DEFAULT_FEES, ...feesPatch } as any,
    partPaymentAed: 0,
    partPaymentMonth: 0,
    otherLoanEmiAed: 0,
    options: [{ ...base, ...optionPatch }],
  })
}

try {
  // ---------------------------------------------------------------- 1. proposal fee model
  {
    const resale = proposalFor('Resale')
    const r = resale.outcomes[0]!
    assert.ok(r.ok, `Resale option must be valid: ${JSON.stringify(r)}`)
    if (!r.ok) throw new Error('unreachable')
    const keys = r.result.costLines.map(l => l.key)
    for (const k of ['down', 'dld', 'agency', 'mreg', 'processing', 'valuation', 'trustee']) assert.ok(keys.includes(k), `Resale must list ${k}`)
    assert.equal(sum(r.result.costLines.map(l => l.amountAed)), Math.round(r.result.customerPaysAed * 100) / 100, 'Upfront cash = sum of its lines')
    assert.equal(r.result.costLines.find(l => l.key === 'dld')!.amountAed, 3_000_000 * 0.04 + 580, 'DLD 4% + AED 580')
    const enbdDefaults = bankOptionDefaults('ENBD', 'STL', 80, 300)
    assert.equal(r.result.costLines.find(l => l.key === 'valuation')!.amountAed, enbdDefaults.valuationFeeAed, 'Valuation is its own line at the bank fee')
    assert.equal(r.result.costLines.find(l => l.key === 'processing')!.amountAed, r.result.processingFeeAed, 'Processing is its own line')

    const handover = proposalFor('Handover').outcomes[0]!
    assert.ok(handover.ok)
    if (handover.ok) {
      const hk = handover.result.costLines.map(l => l.key)
      assert.ok(!hk.includes('dld') && !hk.includes('agency'), 'Handover: DLD paid at Oqood, no agency — not charged again')
    }

    const buyout = proposalFor('Buyout', {}, { loanAmountAed: 1_500_000 }).outcomes[0]!
    assert.ok(buyout.ok)
    if (buyout.ok) {
      const settle = buyout.result.costLines.find(l => l.key === 'settlement')
      assert.ok(settle, 'Buyout lists the current bank early settlement fee')
      assert.equal(settle!.amountAed, 10_500, 'CBUAE cap: 1% max AED 10,000 + 5% VAT')
      assert.ok(!buyout.result.costLines.some(l => l.key === 'dld' || l.key === 'agency'), 'Buyout: no DLD transfer or agency fee')
    }
    const buyoutEntered = proposalFor('Buyout', { existingBankSettlementAed: 4_200 }, { loanAmountAed: 1_500_000 }).outcomes[0]!
    if (buyoutEntered.ok) assert.equal(buyoutEntered.result.costLines.find(l => l.key === 'settlement')!.amountAed, 4_200)

    // exact loan and edited fees
    const exact = proposalFor('Resale', {}, { loanAmountAed: 2_123_457, valuationFeeAed: 0, processingFeeMode: 'waived' }).outcomes[0]!
    assert.ok(exact.ok, 'Exact loan under the LTV cap is valid')
    if (exact.ok) {
      assert.equal(exact.result.loanAmountAed, 2_123_457, 'Typed loan is kept exactly')
      assert.equal(exact.result.processingFeeAed, 0, 'Waived processing fee = 0')
      assert.equal(exact.result.costLines.find(l => l.key === 'valuation')!.amountAed, 0, 'Valuation 0 when waived')
      assert.match(exact.result.costLines.find(l => l.key === 'valuation')!.basis, /waived/i, 'Basis follows the edited valuation fee')
    }
    const over = proposalFor('Resale', {}, { loanAmountAed: 2_400_001 }).outcomes[0]!
    assert.equal(over.ok, false, 'Loan one dirham over the 80% cap is refused')
    const atCap = proposalFor('Resale', {}, { loanAmountAed: 2_400_000 }).outcomes[0]!
    assert.equal(atCap.ok, true, 'Loan exactly at the cap is accepted (no rounding false-fail)')
  }

  // ---------------------------------------------------------------- 2. eligibility cash = proposal cash
  {
    const fees = { ...DEFAULT_FEES, agencyPct: 2, arrangementFeeAed: 0 }
    const input = {
      monthlyIncomeAed: 90_000,
      propertyValueAed: 3_000_000,
      existingEmisAed: 0,
      creditCardLimitsAed: 0,
      residency: 'expat_resident' as const,
      employment: 'salaried' as const,
      firstProperty: true,
      preference: 'all' as const,
      tenureYears: 25,
      loanProfile: 'STL' as const,
      ageYears: 35,
      transactionType: 'Resale' as const,
      closingFees: fees,
    }
    const banks = evaluateBanks(input)
    const enbd = banks.find(b => b.bank.code === 'ENBD')!
    assert.ok(enbd.maxLoanAed > 0, 'ENBD eligible')
    const opt = bankOptionDefaults('ENBD', 'STL', 80, 300)
    const prop = calculateProposal({
      propertyValueAed: 3_000_000,
      residency: 'UAE Resident (Expat)',
      employment: 'Salaried',
      transactionType: 'Resale',
      firstProperty: true,
      fees,
      partPaymentAed: 0,
      partPaymentMonth: 0,
      otherLoanEmiAed: 0,
      options: [{ ...opt, loanAmountAed: enbd.maxLoanAed }],
    }).outcomes[0]!
    assert.ok(prop.ok)
    if (prop.ok) {
      assert.ok(
        Math.abs(enbd.totalHandoverCashAed - prop.result.customerPaysAed) <= 1,
        `Eligibility cash ${enbd.totalHandoverCashAed} must equal proposal upfront ${prop.result.customerPaysAed}`,
      )
    }
    const summary = buildEligibilitySummary(input, banks)
    assert.ok(summary.handover.feeLines.some(l => l.key === 'agency'), 'Eligibility lists the agency fee for resale')
    assert.ok(summary.handover.feeLines.some(l => l.key === 'processing') && summary.handover.feeLines.some(l => l.key === 'valuation'))
    const handoverSummary = buildEligibilitySummary({ ...input, transactionType: 'Handover' }, evaluateBanks({ ...input, transactionType: 'Handover' }))
    assert.ok(!handoverSummary.handover.feeLines.some(l => l.key === 'dld'), 'Eligibility handover has no second DLD fee')
    assert.equal(maxLtvPct({ residency: 'Non-Resident', employment: 'Non-Resident (Salaried)', propertyValueAed: 2e6, firstProperty: true }), 60)
  }

  // ---------------------------------------------------------------- 2b. eligibility checklist and recommendations
  {
    const baseInput: any = {
      monthlyIncomeAed: 30_000, propertyValueAed: 2_000_000, existingEmisAed: 2_000, creditCardLimitsAed: 50_000,
      residency: 'expat_resident', employment: 'salaried', firstProperty: true, preference: 'all', tenureYears: 25, ageYears: 40,
    }
    const assess = (patch: Record<string, unknown>) => {
      const input = { ...baseInput, ...patch }
      const rows = evaluateBanks(input)
      const summary = buildEligibilitySummary(input, rows)
      return { a: buildEligibilityAssessment(input, rows, summary), summary }
    }
    const statusOf = (a: any, key: string) => a.checks.find((c: any) => c.key === key)?.status

    const ok = assess({})
    assert.equal(ok.a.status, 'eligible')
    assert.equal(ok.a.failCount, 0, JSON.stringify(ok.a.checks))
    for (const key of ['inputs', 'age', 'min_salary', 'existing_dbr', 'stressed_dbr', 'ltv', 'banks']) assert.equal(statusOf(ok.a, key), 'pass', key)
    assert.ok(ok.a.recommendations.some((r: any) => r.key === 'apply' && r.tone === 'go'))
    const cash = ok.a.recommendations.find((r: any) => r.key === 'cash')!
    assert.ok(cash.title.includes(Math.round(ok.summary.handover.totalCashAtHandoverAed).toLocaleString('en-US')), 'Cash step uses the handover total')

    const limited = assess({ monthlyIncomeAed: 18_000, tenureYears: 15 })
    assert.equal(limited.a.status, 'limited')
    assert.equal(statusOf(limited.a, 'ltv'), 'warn')
    const down = limited.a.recommendations.find((r: any) => r.key === 'extra_down')!
    assert.ok(down.title.includes(limited.summary.shortfallVsLtvAed.toLocaleString('en-US')), 'Extra down payment = shortfall vs LTV')
    const tenure = limited.a.recommendations.find((r: any) => r.key === 'tenure')
    assert.ok(tenure && tenure.title.includes('25 years'), 'Longer tenure suggested when age allows')
    const longer = evaluateBanks({ ...baseInput, monthlyIncomeAed: 18_000, tenureYears: 25 })
    assert.ok(tenure.detail.includes(longer.find((r: any) => r.verdict !== 'Not eligible')!.maxLoanAed.toLocaleString('en-US')), 'Tenure step quotes the re-run loan')

    const broken = assess({ monthlyIncomeAed: 9_000, existingEmisAed: 6_000 })
    assert.equal(broken.a.status, 'not_eligible')
    assert.equal(statusOf(broken.a, 'existing_dbr'), 'fail')
    assert.equal(statusOf(broken.a, 'min_salary'), 'fail')
    assert.ok(broken.a.recommendations.some((r: any) => r.key === 'clear_emis' && r.detail.includes('back within the 50% cap')))
    assert.ok(!broken.a.recommendations.some((r: any) => r.key === 'cash'), 'No cash plan when nothing can be lent')

    const old = assess({ ageYears: 66 })
    assert.equal(statusOf(old.a, 'age'), 'fail')
    assert.ok(evaluateBanks({ ...baseInput, ageYears: 66 }).every((r: any) => r.verdict !== 'Eligible'))

    const missing = assess({ propertyValueAed: 0 })
    assert.equal(statusOf(missing.a, 'inputs'), 'fail')
    assert.equal(missing.a.recommendations[0].key, 'inputs')

    // The bank count covers every bank shown, not only the rate sheet.
    const shown = assess({}).a
    const withPanel = buildEligibilityAssessment(baseInput, evaluateBanks(baseInput), undefined, [...evaluateBanks(baseInput).map((r: any) => r.verdict), 'Eligible', 'Not offered'])
    assert.notEqual(shown.checks.find((c: any) => c.key === 'banks')!.value, withPanel.checks.find((c: any) => c.key === 'banks')!.value)
  }

  // ---------------------------------------------------------------- 3. bank reply reading
  {
    const cases: Array<[string, string, string]> = [
      ['Pre-Approval (AIP) Issued — File BW-REF-2026-AAAAAA', 'AIP is approved. Please schedule panel valuation.', 'PRE_APPROVAL_ISSUED'],
      ['Update', 'Regret to inform the pre-approval request has been declined.', 'DECLINED_OR_RISK'],
      ['Docs', 'Please provide salary certificate for pre-approval.', 'ADDITIONAL_DOCS_REQUESTED'],
      ['Re', 'The loan will be disbursed once the trustee appointment is confirmed. Kindly share the signed FOL.', 'ADDITIONAL_DOCS_REQUESTED'],
      ['Re', 'The salary certificate was rejected as it is older than 30 days. Kindly resubmit.', 'ADDITIONAL_DOCS_REQUESTED'],
      ['AIP', 'The AIP has not yet been issued. We need the following documents: passport copy.', 'ADDITIONAL_DOCS_REQUESTED'],
      ['Done', 'We confirm the loan amount has been disbursed today.', 'DISBURSAL_CONFIRMED'],
      ['FOL', 'Please find the Final Offer Letter attached.', 'FOL_ISSUED'],
    ]
    for (const [subject, body, want] of cases) {
      assert.equal(analyzeBankMailDeterministic({ subject, body }).intent, want, `${body}`)
    }
    const approvedNoAsk = analyzeBankMailDeterministic({ subject: 'AIP', body: 'AIP approved. Salary certificate received, thank you.' })
    assert.deepEqual(approvedNoAsk.requestedDocuments, [], 'A mentioned document is not a request unless the bank asks for it')

    assert.equal(canonicalBankKey('ENBD'), canonicalBankKey('Emirates NBD'))
    assert.equal(canonicalBankKey('Dubai Islamic Bank'), canonicalBankKey('DIB'))
    const bl: Record<string, any> = { bankName: 'ENBD', status: 'Pre-Approved' }
    assert.equal(applyBankStatus(bl, 'Bank Revert — Docs Requested', { by: 'bank', event: 'docs', auto: true }).to, 'Pre-Approved', 'Auto status never goes backwards')
    assert.equal(applyBankStatus(bl, 'Declined', { by: 'bank', event: 'declined', auto: true }).to, 'Declined', 'Decline always applies')
    assert.equal((bl.history as unknown[]).length, 2, 'Each bank event is on the bank timeline')
    assert.deepEqual(stageEvidenceGaps('04_COLLECT_PAPERS', [], []), [], 'Early stages need nothing extra')
    const noAip = stageEvidenceGaps('06_PRE_APPROVAL', [{ doc_name: 'Passport', status: 'uploaded', mandatory: 1 }], [{ status: 'Emailed to Bank' }])
    assert.ok(noAip.some(g => g.startsWith('No pre-approval')), JSON.stringify(noAip))
    assert.deepEqual(stageEvidenceGaps('06_PRE_APPROVAL', [{ doc_name: 'Passport', status: 'uploaded', mandatory: 1 }], [{ status: 'Pre-Approved' }]), [])
    assert.deepEqual(
      stageEvidenceGaps('06_PRE_APPROVAL', [{ doc_name: 'AIP letter', status: 'verified', mandatory: 0 }], [{ status: 'Underwriting' }]),
      [],
      'An uploaded AIP counts even before the bank status is updated',
    )
    assert.ok(stageEvidenceGaps('11_COMMISSION', [], [{ status: 'FOL Issued' }]).includes('No bank shows the loan as disbursed'))
    assert.ok(docMatchesRequest('Salary Certificate (Main Applicant)', 'Salary Certificate'))
    assert.ok(!docMatchesRequest('Passport Copy', 'Salary Certificate'))
  }

  // ---------------------------------------------------------------- 4. case workflow end-to-end
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!
    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, `login ${email}: ${res.body}`)
      const raw = res.headers['set-cookie']
      const list = Array.isArray(raw) ? raw : [String(raw)]
      const cookie = list.map(l => l.split(';')[0]!).find(c => c.startsWith(`${COOKIE}=`))!
      return { cookie, 'x-bw-client': 'web', 'content-type': 'application/json' }
    }
    const userId = (email: string) => q.val<number>(`SELECT id FROM users WHERE lower(email) = ?`, email)!
    const notesFor = (uid: number) =>
      q.all<{ title: string; link: string }>(`SELECT title, link FROM notifications WHERE user_id = ? ORDER BY id`, uid)

    const advisorH = await login('advisor1@betterwaymortgages.ae')
    const opsH = await login('operations@betterwaymortgages.ae')
    const advisorId = userId('advisor1@betterwaymortgages.ae')
    const opsId = userId('operations@betterwaymortgages.ae')
    const tmId = userId('manager@betterwaymortgages.ae')
    const advisor2Id = userId('advisor2@betterwaymortgages.ae')

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/case-logins',
      headers: advisorH,
      payload: JSON.stringify({
        propertyDetails: { emirate: 'Dubai', propertyValueAed: 3_000_000, requestedLoanAed: 2_400_000 },
        mainApplicant: { fullName: 'Workflow Client', phone: '+971501234567', employmentType: 'salaried' },
      }),
    })
    assert.equal(created.statusCode, 201, created.body)
    const cl = created.json().caseLogin
    assert.equal(cl.coordinatorUserId, opsId, 'Operations desk is the coordinator on a new case')
    assert.equal(cl.propertyDetails.community, 'To be confirmed', 'No invented community')
    const opsNotes = notesFor(opsId)
    assert.ok(opsNotes.some(n => n.title.includes(cl.refId) && n.link === `/coordinator?ref=${encodeURIComponent(cl.refId)}`), 'Coordinator notified with a working link')
    assert.ok(notesFor(tmId).some(n => n.title.includes(cl.refId)), 'Team manager notified')
    assert.ok(!notesFor(advisorId).some(n => n.title.includes('New Mortgage Application')), 'The advisor who logged it is not notified of their own action')

    // Coordinator emails Emirates NBD; the reply comes from "ENBD" — same bank record.
    const out = await app.inject({
      method: 'POST',
      url: `/api/v1/case-logins/${cl.id}/bank-mail`,
      headers: opsH,
      payload: JSON.stringify({ direction: 'OUTBOUND_TO_BANK', bankName: 'Emirates NBD', toEmail: 'rm@emiratesnbd.com', subject: 'Submission', body: 'Pack attached' }),
    })
    assert.equal(out.statusCode, 200, out.body)
    assert.equal(out.json().delivery.sent, false, 'Without SMTP the email is logged, not sent')
    assert.equal(out.json().caseLogin.bankMailThread[0].delivery, 'logged')
    assert.ok(notesFor(advisorId).some(n => n.title.startsWith('Email to Emirates NBD')), 'Advisor sees the coordinator emailed the bank')

    // With SMTP set, a send that does not go out (here: the test database counts as the demo workspace,
    // which never emails banks) is still logged and marked as failed with the reason.
    setSettings({ smtp_host: '127.0.0.1', smtp_port: 1, smtp_from: 'desk@betterwaymortgages.ae' })
    const failed = await app.inject({
      method: 'POST',
      url: `/api/v1/case-logins/${cl.id}/bank-mail`,
      headers: opsH,
      payload: JSON.stringify({ direction: 'OUTBOUND_TO_BANK', bankName: 'Emirates NBD', toEmail: 'rm@emiratesnbd.com', subject: 'Follow-up', body: 'Any update?' }),
    })
    assert.equal(failed.statusCode, 200, failed.body)
    assert.equal(failed.json().delivery.sent, false)
    assert.equal(failed.json().caseLogin.bankMailThread[0].delivery, 'failed')
    assert.match(failed.json().caseLogin.bankMailThread[0].deliveryError, /demo workspace/, 'Reason for the failed send is kept')
    setSettings({ smtp_host: '', smtp_from: '' })

    const hook = (body: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/case-logins/bank-mail-webhook',
        headers: { 'content-type': 'application/json', 'x-webhook-secret': process.env.BW_BANK_MAIL_WEBHOOK_SECRET! },
        payload: JSON.stringify({ caseRefId: cl.refId, ...body }),
      })
    const docsMail = await hook({ bankName: 'ENBD', fromEmail: 'underwriting@emiratesnbd.com', subject: 'Docs', body: 'Please provide updated Salary Certificate.', messageId: 'wf-1' })
    assert.equal(docsMail.statusCode, 201, docsMail.body)
    let row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, Number(cl.id))!
    let banks = JSON.parse(row.bank_logins_json)
    assert.equal(banks.length, 1, 'ENBD reply matched to the Emirates NBD record')
    assert.equal(banks[0].status, 'Bank Revert — Docs Requested')
    let reqs = JSON.parse(row.bank_doc_requests_json)
    assert.equal(reqs.length, 1)
    assert.equal(reqs[0].status, 'PENDING')
    assert.ok(notesFor(advisorId).some(n => n.title.startsWith('Emirates NBD replied')), 'Advisor notified of the bank reply')

    // Reply from a sender at the same domain with no bank name still lands on Emirates NBD.
    const aip = await hook({ fromEmail: 'credit@emiratesnbd.com', subject: `AIP issued ${cl.refId}`, body: 'Pre-approval issued.', messageId: 'wf-2' })
    assert.equal(aip.json().pipelineStage, '06_PRE_APPROVAL')
    row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, Number(cl.id))!
    banks = JSON.parse(row.bank_logins_json)
    assert.equal(banks.length, 1)
    assert.equal(banks[0].status, 'Pre-Approved')
    await hook({ bankName: 'Emirates NBD', fromEmail: 'credit@emiratesnbd.com', subject: 'Valuation docs', body: 'Kindly submit the Title Deed copy.', messageId: 'wf-3' })
    row = q.get<Record<string, any>>(`SELECT * FROM case_logins WHERE id = ?`, Number(cl.id))!
    banks = JSON.parse(row.bank_logins_json)
    assert.equal(banks[0].status, 'Pre-Approved', 'A later document request does not undo the pre-approval')
    assert.ok(banks[0].history.length >= 4, 'Bank timeline keeps every event')

    // Staff upload of the salary certificate closes the bank request.
    const docs = q.all<{ id: number; doc_name: string }>(`SELECT id, doc_name FROM case_login_documents WHERE case_login_id = ?`, Number(cl.id))
    const salaryDoc = docs.find(d => /salary certificate/i.test(d.doc_name))
    assert.ok(salaryDoc, `checklist has a salary certificate: ${docs.map(d => d.doc_name).join(', ')}`)
    const up = await app.inject({
      method: 'POST',
      url: `/api/v1/case-logins/${cl.id}/documents`,
      headers: opsH,
      payload: JSON.stringify({ docId: String(salaryDoc!.id), fileName: 'salary.pdf', mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.4 test').toString('base64') }),
    })
    assert.equal(up.statusCode, 200, up.body)
    reqs = up.json().caseLogin.bankAdditionalDocRequests
    const salaryReq = reqs.find((r: any) => r.docName === 'Salary Certificate')
    assert.equal(salaryReq.status, 'RECEIVED', 'Upload closes the matching bank request')
    const titleReq = reqs.find((r: any) => /title deed/i.test(r.docName))
    assert.equal(titleReq.status, 'PENDING')

    const sent = await app.inject({
      method: 'PATCH',
      url: `/api/v1/case-logins/${cl.id}`,
      headers: opsH,
      payload: JSON.stringify({ bankDocRequest: { id: salaryReq.id, status: 'SENT_TO_BANK' } }),
    })
    assert.equal(sent.statusCode, 200, sent.body)

    // Moving ahead without the evidence is allowed, but the coordinator is told what is missing.
    const jump = await app.inject({ method: 'PATCH', url: `/api/v1/case-logins/${cl.id}`, headers: opsH, payload: JSON.stringify({ pipelineStage: '08_FOL' }) })
    assert.equal(jump.statusCode, 200, jump.body)
    const warnings: string[] = jump.json().warnings
    assert.ok(warnings.includes('No valuation recorded') && warnings.includes('No final offer letter (FOL) recorded'), JSON.stringify(warnings))
    assert.ok(!warnings.some(w => w.startsWith('No pre-approval')), 'The ENBD pre-approval counts')
    const hist = JSON.parse(q.get<Record<string, any>>(`SELECT stage_history_json FROM case_logins WHERE id = ?`, Number(cl.id))!.stage_history_json)
    assert.deepEqual(hist[hist.length - 1].evidenceMissing, warnings, 'Missing evidence is kept on the stage history')

    // Case list finds the advisor's case even when it is not among the newest company-wide.
    const listed = await app.inject({ method: 'GET', url: '/api/v1/case-logins?limit=5', headers: advisorH })
    assert.equal(listed.statusCode, 200, listed.body)
    assert.ok(listed.json().caseLogins.some((c: any) => c.id === cl.id), 'Advisor sees their own case')

    // Advisors cannot hand the case over; the operations desk can.
    const denied = await app.inject({ method: 'PATCH', url: `/api/v1/case-logins/${cl.id}`, headers: advisorH, payload: JSON.stringify({ coordinatorUserId: advisor2Id }) })
    assert.equal(denied.statusCode, 403)
    const handover = await app.inject({ method: 'PATCH', url: `/api/v1/case-logins/${cl.id}`, headers: opsH, payload: JSON.stringify({ coordinatorUserId: advisor2Id }) })
    assert.equal(handover.statusCode, 200, handover.body)
    assert.equal(handover.json().caseLogin.coordinatorUserId, advisor2Id)
    const advisor2H = await login('advisor2@betterwaymortgages.ae')
    const asCoordinator = await app.inject({ method: 'GET', url: `/api/v1/case-logins/${cl.id}`, headers: advisor2H })
    assert.equal(asCoordinator.statusCode, 200, 'The assigned coordinator can open the case')
    assert.ok(notesFor(advisor2Id).some(n => n.title.startsWith(`Coordinator for ${cl.refId}`)), 'New coordinator notified')

    // Stage SLA and stale bank document reminders (once per case per day).
    const future = new Date(Date.now() + 10 * 24 * 3_600_000)
    const first = runCaseLoginSlaSweep(future)
    assert.ok(first.stageAlerts >= 1 && first.docAlerts >= 1, `SLA sweep should alert: ${JSON.stringify(first)}`)
    const before = notesFor(advisor2Id).length
    runCaseLoginSlaSweep(future)
    assert.equal(notesFor(advisor2Id).length, before, 'Re-running the sweep the same day does not repeat reminders')

    // ---------------------------------------------------------------- 5. live alerts for tasks and owner items
    const ownerH = await login('warda@betterwaymortgages.ae')
    const ownerId = userId('warda@betterwaymortgages.ae')
    const liveEvents: any[] = []
    const unsub = pgPubSub.subscribe(`notify:${liveScope()}:${advisorId}`, (ev: any) => liveEvents.push(ev))
    const lastFor = (uid: number) =>
      q.get<{ kind: string; title: string; body: string; link: string }>(`SELECT kind, title, body, link FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1`, uid)!
    const waitFor = async (pred: () => boolean) => {
      for (let i = 0; i < 50 && !pred(); i++) await new Promise(r => setTimeout(r, 20))
      return pred()
    }

    const ownerTask = await app.inject({ method: 'POST', url: '/api/home/tasks', headers: ownerH, payload: JSON.stringify({ title: 'Call the client about the AIP', assignee_id: advisorId, priority: 'High' }) })
    assert.equal(ownerTask.statusCode, 201, ownerTask.body)
    const taskId = ownerTask.json().task.id
    const alert = lastFor(advisorId)
    assert.equal(alert.kind, 'owner', 'A task from the owner is flagged as an owner item')
    assert.ok(alert.title.startsWith('Owner task from'), alert.title)
    assert.ok(alert.body.includes('High priority'), alert.body)
    assert.equal(alert.link, '/home?open=tasks', 'Task alerts open the tasks list (web home board, phone Tasks tab)')
    const mobileList = await app.inject({ method: 'GET', url: '/api/v1/notifications', headers: advisorH })
    assert.equal(mobileList.statusCode, 200, mobileList.body)
    assert.equal(mobileList.json().notifications.find((n: any) => n.title === alert.title)?.kind, 'owner', 'The phone app gets the kind for its pop-up')
    assert.ok(await waitFor(() => liveEvents.some(e => e.title === alert.title)), 'Assignee receives it on the live stream')

    const intruder = await app.inject({ method: 'PATCH', url: `/api/home/tasks/${taskId}`, headers: advisor2H, payload: JSON.stringify({ status: 'Done' }) })
    assert.equal(intruder.statusCode, 403, 'Someone else cannot change the task')
    const done = await app.inject({ method: 'PATCH', url: `/api/home/tasks/${taskId}`, headers: advisorH, payload: JSON.stringify({ status: 'Done' }) })
    assert.equal(done.statusCode, 200, done.body)
    assert.ok(lastFor(ownerId).title.startsWith('Task done: Call the client'), 'Owner hears when the task is done')

    const mine = await app.inject({ method: 'POST', url: '/api/home/tasks', headers: advisorH, payload: JSON.stringify({ title: 'Self reminder' }) })
    assert.equal(mine.statusCode, 201)
    assert.notEqual(lastFor(advisorId).title, 'Task assigned by Advisor', 'No alert for a task you give yourself')

    // Generic record screen: assignment and re-assignment alert the new assignee.
    const generic = await app.inject({ method: 'POST', url: '/api/e/tasks', headers: ownerH, payload: JSON.stringify({ title: 'Chase valuation report', assignee_id: advisor2Id }) })
    assert.equal(generic.statusCode, 201, generic.body)
    assert.ok(lastFor(advisor2Id).title.startsWith('Owner task from'), 'Generic task assignment alerts the assignee')
    assert.equal(lastFor(advisor2Id).link, `/e/tasks/${generic.json().id}`)
    const reassigned = await app.inject({ method: 'PATCH', url: `/api/e/tasks/${generic.json().id}`, headers: ownerH, payload: JSON.stringify({ assignee_id: advisorId }) })
    assert.equal(reassigned.statusCode, 200, reassigned.body)
    assert.ok(lastFor(advisorId).body.startsWith('Chase valuation report'), 'Re-assignment alerts the new assignee')

    // Owner note to one person, then an owner broadcast.
    const note = await app.inject({ method: 'POST', url: '/api/home/notes', headers: ownerH, payload: JSON.stringify({ title: 'Bank visit', body: 'Meet ENBD at 3pm', for_user_id: advisor2Id }) })
    assert.equal(note.statusCode, 201, note.body)
    assert.ok(lastFor(advisor2Id).title.startsWith('Note from') && lastFor(advisor2Id).kind === 'owner')
    const broadcast = await app.inject({ method: 'POST', url: '/api/home/notes', headers: ownerH, payload: JSON.stringify({ title: 'Office closed Friday', broadcast: true }) })
    assert.equal(broadcast.statusCode, 201, broadcast.body)
    assert.ok(lastFor(opsId).body.includes('Office closed Friday'), 'Owner broadcast reaches all staff')

    // Notes written in the phone app alert the same way.
    const phoneNote = await app.inject({ method: 'POST', url: '/api/v1/office/notes', headers: ownerH, payload: JSON.stringify({ record: { kind: 'note', title: 'Valuer at 11', body: 'Meet at the unit', audience: String(advisor2Id), audienceName: 'Advisor' } }) })
    assert.equal(phoneNote.statusCode, 201, phoneNote.body)
    assert.ok(lastFor(advisor2Id).title.startsWith('Note from') && lastFor(advisor2Id).kind === 'owner', JSON.stringify(lastFor(advisor2Id)))
    assert.equal(lastFor(advisor2Id).link, '/home?open=office-notes')
    const opsBefore = notesFor(opsId).length
    const teamNote = await app.inject({ method: 'POST', url: '/api/v1/office/notes', headers: advisorH, payload: JSON.stringify({ record: { kind: 'note', title: 'Cake in the pantry', audience: 'all' } }) })
    assert.equal(teamNote.statusCode, 201, teamNote.body)
    assert.equal(notesFor(opsId).length, opsBefore, 'Only an owner note to everyone alerts the whole team')

    // Owner decision goes back to whoever asked.
    const now = new Date().toISOString()
    const apprId = q.insert(
      `INSERT INTO owner_approvals(approval_kind, approval_mode, requires_dual_owner, reference_table, reference_id, title, requested_by, status, created_at, updated_at)
       VALUES ('expense', '1_OF_2', 0, 'expenses', '1', 'Client gift voucher', ?, 'PENDING', ?, ?)`,
      advisorId, now, now,
    )
    const decided = await app.inject({ method: 'POST', url: `/api/decisions/${apprId}/decide`, headers: ownerH, payload: JSON.stringify({ decision: 'REJECTED', note: 'Over budget' }) })
    assert.equal(decided.statusCode, 200, decided.body)
    assert.ok(lastFor(advisorId).title.startsWith('Rejected by') && lastFor(advisorId).body === 'Over budget', JSON.stringify(lastFor(advisorId)))

    // The browser gets a one-time ticket for the live stream.
    const ticket = await app.inject({ method: 'POST', url: '/api/auth/stream-ticket', headers: advisorH, payload: '{}' })
    assert.equal(ticket.statusCode, 200, ticket.body)
    assert.ok(String(ticket.json().ticket || '').includes('.'))
    unsub()

    await app.close()
  })

  console.log('PASS: mortgage-workflow-consistency (fee model, eligibility = proposal cash, bank mail reading, coordinator & per-bank tracking, SLA)')
} finally {
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
