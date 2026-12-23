// Co-applicants on a new Mortgage Application: any number up to the limit, each asked for the same documents as the
// main applicant, property documents once, shown to staff, the client portal, the deals board and the studio.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayCoApplicants2026!'
process.env.BW_SESSION_SECRET = 'bw-co-applicants-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-co-applicants-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { CORE_DOCUMENT_CHECKLIST, MAX_CO_APPLICANTS, employmentForResidency, employmentProfileLabel, readCoApplicants, residencyLabel, residencyValue } =
  await import('../src/shared/mortgage/workflow')
const { statementHolder } = await import('../src/shared/mortgage/statement-requirements')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_coapp_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'co-applicants.db'))

const PROPERTY = { emirate: 'Dubai', community: 'Dubai Hills', propertyValueAed: 2_500_000, requestedLoanAed: 2_000_000 }
const MAIN = { fullName: 'Karim Haddad', phone: '+971501112233', employmentType: 'salaried', monthlyIncomeAed: 40_000 }
const CO = [
  { fullName: 'Lina Haddad', relationshipToMain: 'Spouse', phone: '+971501112234' },
  { fullName: 'Sami Haddad', relationshipToMain: 'Brother' },
  { fullName: 'Rana Haddad', relationshipToMain: 'Sister' },
]

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
      assert.equal(res.statusCode, 200, res.body)
      const raw = res.headers['set-cookie']
      const cookie = (Array.isArray(raw) ? raw : [String(raw)]).map(l => l.split(';')[0] ?? '').find(c => c.startsWith(`${COOKIE}=`)) ?? ''
      return { cookie, 'x-bw-client': 'web' }
    }
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const officeAdmin = await login('admin@betterwaymortgages.ae')
    const call = async (method: string, url: string, payload?: object, headers = advisor) => {
      const r = await app.inject({ method: method as 'GET', url, headers, ...(payload ? { payload } : {}) })
      return { status: r.statusCode, json: JSON.parse(r.body || '{}'), body: r.body }
    }
    const create = (extra: object) => call('POST', '/api/v1/case-logins', { propertyDetails: PROPERTY, mainApplicant: MAIN, ...extra })
    const namesOf = (docs: any[], owner: string) => docs.filter(d => d.owner === owner).map(d => d.name)
    const propertyCount = CORE_DOCUMENT_CHECKLIST.filter(d => d.category === 'Property').length

    // ---- 1. Three co-applicants: each gets exactly the main applicant's documents, property once ----
    const created = await create({ coApplicants: CO, clientProvidedPassword: 'ClientPortalCoApp2026!' })
    assert.equal(created.status, 201, created.body)
    const cl = created.json.caseLogin
    assert.deepEqual(cl.coApplicants.map((c: any) => c.fullName), CO.map(c => c.fullName))
    assert.equal(cl.coApplicants[0].relationshipToMain, 'Spouse')
    assert.equal(cl.coBorrower.fullName, 'Lina Haddad', 'first co-applicant stays readable as coBorrower for older phone builds')

    const owners = [...new Set(cl.documents.map((d: any) => d.owner))]
    assert.deepEqual(owners, ['main_applicant', 'co_borrower', 'co_borrower_2', 'co_borrower_3', 'property'])
    const mainDocs = namesOf(cl.documents, 'main_applicant')
    assert.ok(mainDocs.length >= 8, 'main applicant has the full personal list')
    for (const owner of ['co_borrower', 'co_borrower_2', 'co_borrower_3']) {
      assert.deepEqual(namesOf(cl.documents, owner), mainDocs, `${owner} needs the same documents as the main applicant`)
      assert.deepEqual(
        cl.documents.filter((d: any) => d.owner === owner).map((d: any) => d.mandatory),
        cl.documents.filter((d: any) => d.owner === 'main_applicant').map((d: any) => d.mandatory),
        `${owner} has the same mandatory documents`,
      )
    }
    assert.equal(namesOf(cl.documents, 'property').length, propertyCount, 'property documents are asked once')
    assert.equal(cl.documents.length, mainDocs.length * 4 + propertyCount)
    assert.equal(new Set(cl.documents.map((d: any) => d.docKey)).size, cl.documents.length, 'every document has its own key')

    // Reading the case back gives the same list
    const fetched = await call('GET', `/api/v1/case-logins/${cl.id}`)
    assert.equal(fetched.status, 200, fetched.body)
    assert.equal(fetched.json.caseLogin.coApplicants.length, 3)

    // ---- 2. The deals board case lists every co-applicant ----
    const mc = q.get<{ co_borrower_name: string; has_co_borrower: number | boolean }>(
      `SELECT co_borrower_name, has_co_borrower FROM mortgage_cases WHERE case_no = ? AND deleted_at IS NULL`,
      cl.refId,
    )
    assert.equal(mc?.co_borrower_name, 'Lina Haddad, Sami Haddad, Rana Haddad')
    assert.ok(Boolean(mc?.has_co_borrower))

    // ---- 3. Client portal: the client sees every co-applicant and whose document each slot is ----
    const portal = await app.inject({
      method: 'POST',
      url: '/api/v1/portal/auth',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({ refId: cl.refId, password: 'ClientPortalCoApp2026!' }),
    })
    assert.equal(portal.statusCode, 200, portal.body)
    const application = JSON.parse(portal.body).application
    assert.equal(application.coApplicants.length, 3)
    assert.ok(application.documents.some((d: any) => d.owner === 'co_borrower_3'))

    // ---- 4. Letters & Templates autofill names every co-applicant ----
    const sources = await call('GET', '/api/studio/autofill-sources', undefined, officeAdmin)
    assert.equal(sources.status, 200, sources.body)
    const src = sources.json.caseLogins.find((c: any) => c.id === Number(cl.id))
    assert.equal(src?.coBorrowerName, 'Lina Haddad, Sami Haddad, Rana Haddad')

    // ---- 5. A bank statement in any co-applicant's name counts as theirs ----
    assert.equal(statementHolder('Account holder: SAMI HADDAD', 'Karim Haddad', mc!.co_borrower_name), 'co_borrower')
    assert.equal(statementHolder('Account holder: KARIM HADDAD', 'Karim Haddad', mc!.co_borrower_name), 'client')
    assert.equal(statementHolder('Account holder: OTHER PERSON', 'Karim Haddad', mc!.co_borrower_name), 'not_found')

    // ---- 6. Older clients sending one coBorrower still work ----
    const single = await create({ coBorrower: { fullName: 'Maya Haddad', relationshipToMain: 'Spouse' } })
    assert.equal(single.status, 201, single.body)
    assert.deepEqual(single.json.caseLogin.coApplicants.map((c: any) => c.fullName), ['Maya Haddad'])
    assert.deepEqual([...new Set(single.json.caseLogin.documents.map((d: any) => d.owner))], ['main_applicant', 'co_borrower', 'property'])

    // ---- 7. No co-applicant: main applicant and property only ----
    const solo = await create({})
    assert.equal(solo.status, 201, solo.body)
    assert.deepEqual(solo.json.caseLogin.coApplicants, [])
    assert.equal(solo.json.caseLogin.coBorrower, null)
    assert.deepEqual([...new Set(solo.json.caseLogin.documents.map((d: any) => d.owner))], ['main_applicant', 'property'])

    // ---- 8. More than the limit is refused; a name is required ----
    const tooMany = Array.from({ length: MAX_CO_APPLICANTS + 1 }, (_, i) => ({ fullName: `Applicant Number ${i + 1}` }))
    assert.equal((await create({ coApplicants: tooMany })).status, 400)
    assert.equal((await create({ coApplicants: [{ fullName: '' }] })).status, 400)

    // ---- 9. A case saved before lists were allowed (one object) still reads as one co-applicant ----
    q.run(`UPDATE case_logins SET co_borrower_json = ? WHERE id = ?`, JSON.stringify({ fullName: 'Old Style Co', relationshipToMain: 'Spouse' }), Number(solo.json.caseLogin.id))
    const legacy = await call('GET', `/api/v1/case-logins/${solo.json.caseLogin.id}`)
    assert.deepEqual(legacy.json.caseLogin.coApplicants.map((c: any) => c.fullName), ['Old Style Co'])
    assert.equal(legacy.json.caseLogin.coBorrower.fullName, 'Old Style Co')
    assert.deepEqual(readCoApplicants('{}'), [], 'an empty saved object is no co-applicant')
    assert.deepEqual(readCoApplicants('not json'), [])

    // ---- 10. The main applicant's employment sets everyone's documents, and the deals board keeps it ----
    const caseRow = (ref: string) =>
      q.get<{ employment_profile: string; residency: string }>(
        `SELECT employment_profile, residency FROM mortgage_cases WHERE case_no = ? AND deleted_at IS NULL`,
        ref,
      )
    const selfEmployed = await create({
      mainApplicant: { ...MAIN, employmentType: 'self_employed_full' },
      coApplicants: CO.slice(0, 2),
    })
    assert.equal(selfEmployed.status, 201, selfEmployed.body)
    const seDocs = selfEmployed.json.caseLogin.documents
    const tradeLicence = 'Trade License (Min 2 Years), MOA & Share Certificate'
    assert.ok(namesOf(seDocs, 'main_applicant').includes(tradeLicence))
    assert.ok(!namesOf(seDocs, 'main_applicant').includes('Last 6 Months Payslips'), 'self-employed is not asked for payslips')
    assert.deepEqual(namesOf(seDocs, 'co_borrower_2'), namesOf(seDocs, 'main_applicant'), 'co-applicants follow the main applicant')
    assert.deepEqual(caseRow(selfEmployed.json.caseLogin.refId), { employment_profile: 'self_employed_full', residency: 'expat_resident' })

    const nonResident = await create({
      mainApplicant: { ...MAIN, employmentType: 'non_resident_salaried', residency: 'Non-Resident' },
      coApplicants: CO.slice(0, 1),
    })
    assert.equal(nonResident.status, 201, nonResident.body)
    const nrDocs = nonResident.json.caseLogin.documents
    assert.ok(namesOf(nrDocs, 'co_borrower').includes('Home Country National ID, Utility Bill & HR Verification Email'))
    assert.ok(!namesOf(nrDocs, 'co_borrower').includes('Emirates ID (Front & Back)'), 'non-residents are not asked for an Emirates ID')
    assert.deepEqual(namesOf(nrDocs, 'co_borrower'), namesOf(nrDocs, 'main_applicant'))
    assert.deepEqual(caseRow(nonResident.json.caseLogin.refId), { employment_profile: 'non_resident_salaried', residency: 'non_resident' })

    // ---- 11. Residency: a UAE national has no visa (family book instead), a non-resident gets the non-resident set ----
    const national = await create({
      mainApplicant: { ...MAIN, residency: 'UAE national' },
      coApplicants: [{ fullName: 'Noura Haddad' }, { fullName: 'Omar Haddad', residency: 'UAE resident (expat)' }],
    })
    assert.equal(national.status, 201, national.body)
    const natDocs = national.json.caseLogin.documents
    assert.ok(!namesOf(natDocs, 'main_applicant').includes('UAE Residency Visa Page'), 'a UAE national is not asked for a residency visa')
    assert.ok(namesOf(natDocs, 'main_applicant').includes('Family Book (Khulasat Al Qaid)'), 'a UAE national is asked for the family book')
    assert.ok(namesOf(natDocs, 'main_applicant').includes('Emirates ID (Front & Back)'))
    assert.deepEqual(namesOf(natDocs, 'co_borrower'), namesOf(natDocs, 'main_applicant'), 'a co-applicant with no residency takes the main one')
    assert.ok(namesOf(natDocs, 'co_borrower_2').includes('UAE Residency Visa Page'), 'an expat co-applicant needs the visa page')
    assert.ok(!namesOf(natDocs, 'co_borrower_2').includes('Family Book (Khulasat Al Qaid)'))
    assert.equal(caseRow(national.json.caseLogin.refId)?.residency, 'uae_national')

    // Residency alone (employment left "salaried") gives a non-resident the non-resident documents
    const nrByResidency = await create({ mainApplicant: { ...MAIN, residency: 'Non-resident' } })
    assert.equal(nrByResidency.status, 201, nrByResidency.body)
    const nrrDocs = namesOf(nrByResidency.json.caseLogin.documents, 'main_applicant')
    assert.ok(nrrDocs.includes('Home Country National ID, Utility Bill & HR Verification Email'))
    assert.ok(!nrrDocs.includes('Emirates ID (Front & Back)'))
    assert.equal(caseRow(nrByResidency.json.caseLogin.refId)?.residency, 'non_resident')
    assert.equal(residencyValue('UAE Resident (Expat)'), 'expat_resident', 'older saved text still reads')
    assert.equal(residencyValue('International'), 'expat_resident', '"national" inside another word is not a UAE national')
    assert.equal(residencyLabel('uae_national'), 'UAE national')
    assert.equal(employmentForResidency('salaried', 'non_resident'), 'non_resident_salaried')
    assert.equal(employmentForResidency('non_resident_self_employed', 'expat_resident'), 'self_employed_full')

    // ---- 12. The step-by-step form's details are kept: client, income, liabilities, property, source ----
    const detailed = await create({
      mainApplicant: {
        ...MAIN,
        whatsapp: '+971501112299',
        nationality: 'Jordanian',
        dateOfBirth: '1988-04-23',
        maritalStatus: 'Married',
        dependents: 2,
        residency: 'UAE resident (expat)',
        employerOrCompanyName: 'Emaar',
        jobTitle: 'Engineer',
        yearsInJob: 4,
        otherIncomeAed: 5_000,
        salaryBank: 'ENBD',
        personalLoanEmiAed: 2_000,
        creditCardLimitsAed: 30_000,
        existingEmisAed: 2_000,
        aecbStatus: 'Clean',
        liabilitiesNotes: 'One personal loan',
      },
      propertyDetails: { ...PROPERTY, transactionType: 'Off-Plan Mortgage', propertyStatus: 'Off-plan', downPaymentAed: 600_000, isOffPlan: true },
      coApplicants: [{ fullName: 'Lina Haddad', residency: 'UAE resident (expat)', monthlyIncomeAed: 15_000, existingEmisAed: 1_000, employerOrCompanyName: 'DHA' }],
      leadChannel: 'Referral',
      referredBy: 'Agent Sara',
      referrerPhone: '+971509998877',
      marketingConsent: 'Opted in',
    })
    assert.equal(detailed.status, 201, detailed.body)
    const dc = detailed.json.caseLogin
    for (const [k, v] of Object.entries({ nationality: 'Jordanian', dateOfBirth: '1988-04-23', dependents: 2, jobTitle: 'Engineer', aecbStatus: 'Clean', creditCardLimitsAed: 30_000 })) {
      assert.equal(dc.mainApplicant[k], v, `mainApplicant.${k} is kept`)
    }
    assert.equal(dc.propertyDetails.transactionType, 'Off-Plan Mortgage')
    assert.equal(dc.propertyDetails.propertyStatus, 'Off-plan')
    assert.equal(dc.propertyDetails.downPaymentAed, 600_000)
    assert.equal(dc.coApplicants[0].monthlyIncomeAed, 15_000)
    assert.equal(dc.coApplicants[0].employerOrCompanyName, 'DHA')
    assert.equal(dc.leadChannel, 'Referral')
    assert.equal(dc.informationSheet.referredBy, 'Agent Sara')
    assert.equal(dc.informationSheet.marketingConsent, 'Opted in')
    assert.equal((await create({ mainApplicant: { ...MAIN, dateOfBirth: '23/04/1988' } })).status, 400, 'a date of birth must be YYYY-MM-DD')

    // ---- 13. Checklist documents up to 25 MB upload (a 13 MB scan used to be refused at 12 MB) ----
    const boundary = '----bwCoAppUpload'
    const bigScan = Buffer.alloc(13 * 1024 * 1024, 0x41)
    const firstDoc = dc.documents.find((d: any) => d.owner === 'main_applicant')
    const multipart = (docId: string, buf: Buffer) =>
      Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="docId"\r\n\r\n${docId}\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="scan.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
        buf,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ])
    const upload = async (buf: Buffer) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/case-logins/${dc.id}/documents`,
        headers: { ...advisor, 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: multipart(firstDoc.id, buf),
      })
    const bigRes = await upload(bigScan)
    assert.equal(bigRes.statusCode, 200, bigRes.body)
    assert.equal(JSON.parse(bigRes.body).caseLogin.documents.find((d: any) => d.id === firstDoc.id).status, 'uploaded')
    const tooBig = await upload(Buffer.alloc(26 * 1024 * 1024, 0x41))
    assert.equal(tooBig.statusCode, 413, tooBig.body)

    // ---- 14. A case opened from an enquiry fills the enquiry in with the details entered ----
    const advisor2 = await login('advisor2@betterwaymortgages.ae')
    const leadRes = await call('POST', '/api/e/leads', {
      company: 'Fatima Noor',
      phone: '+971504445566',
      source: 'WhatsApp',
      marketing_consent: 'Opted in',
      residency: 'expat_resident',
      employment_type: 'salaried',
      monthly_income_aed: 20_000,
    })
    assert.ok([200, 201].includes(leadRes.status), leadRes.body)
    const leadId = Number(leadRes.json.row?.id ?? leadRes.json.id ?? leadRes.json.item?.id)
    assert.ok(leadId > 0, leadRes.body)
    const getLead = async () => {
      const r = await call('GET', `/api/e/leads/${leadId}`)
      return (r.json.row ?? r.json.item ?? r.json) as Record<string, any>
    }
    const fromLead = {
      sourceLeadId: leadId,
      mainApplicant: {
        fullName: 'Fatima Noor',
        phone: '', // hidden on the account: the case takes the enquiry's number
        nationality: 'Emirati',
        residency: 'UAE national',
        employmentType: 'self_employed_full',
        employerOrCompanyName: 'Noor Trading LLC',
        monthlyIncomeAed: 52_000,
        creditCardLimitsAed: 25_000,
        aecbStatus: 'Clean',
      },
      propertyDetails: {
        emirate: 'Dubai',
        community: 'Arabian Ranches',
        propertyType: 'Villa',
        transactionType: 'Buyout / Refinance',
        propertyStatus: 'Ready',
        propertyValueAed: 4_000_000,
        requestedLoanAed: 3_000_000,
        downPaymentAed: 1_000_000,
        tenureYears: 20,
        isFirstHome: false,
        preferredBanks: ['Emirates NBD', 'ADCB'],
      },
      coApplicants: [
        { fullName: 'Hamad Noor', relationshipToMain: 'Spouse', monthlyIncomeAed: 10_000, existingEmisAed: 1_000 },
        { fullName: 'Mariam Noor', monthlyIncomeAed: 5_000 },
      ],
      leadChannel: 'Referral',
      referredBy: 'Agent Omar',
      marketingConsent: 'Unknown',
    }
    // Someone who may not open the enquiry: the case opens, the enquiry is left alone, and its number is not used.
    const notTheirs = await call('POST', '/api/v1/case-logins', { ...fromLead, mainApplicant: { ...fromLead.mainApplicant, phone: '+971509990000' } }, advisor2)
    assert.equal(notTheirs.status, 201, notTheirs.body)
    assert.equal(notTheirs.json.leadUpdated, null, "another advisor's enquiry is not changed")
    assert.equal((await getLead()).nationality ?? null, null)
    assert.equal((await call('POST', '/api/v1/case-logins', fromLead, advisor2)).status, 400, "an enquiry number this person may not open is not used")

    const opened = await call('POST', '/api/v1/case-logins', fromLead)
    assert.equal(opened.status, 201, opened.body)
    assert.equal(opened.json.caseLogin.mainApplicant.phone, '+971504445566', 'a hidden number is taken from the enquiry')
    assert.equal(opened.json.leadUpdated?.id, leadId)
    assert.ok(opened.json.leadUpdated.fields.includes('nationality'), JSON.stringify(opened.json.leadUpdated))
    const lead = await getLead()
    const expected: Record<string, unknown> = {
      nationality: 'Emirati',
      residency: 'uae_national',
      employment_type: 'self_employed_full',
      employer_name: 'Noor Trading LLC',
      monthly_income_aed: 52_000,
      credit_card_limits_aed: 25_000,
      aecb_status: 'Clean',
      interest: 'Buyout / Refinance',
      property_status: 'Ready',
      property_type: 'Villa',
      target_community: 'Arabian Ranches',
      property_value_aed: 4_000_000,
      est_value: 3_000_000,
      down_payment_aed: 1_000_000,
      tenure_years: 20,
      first_property: 'No',
      preferred_banks: 'Emirates NBD, ADCB',
      source: 'Referral',
      referred_by: 'Agent Omar',
      contact_name: 'Hamad Noor, Mariam Noor',
      co_borrower_relation: 'Spouse',
      co_borrower_income_aed: 15_000,
      co_borrower_emi_aed: 1_000,
      phone: '+971504445566',
      marketing_consent: 'Opted in', // "Not asked" on the case does not replace the recorded consent
      status: 'Case Logged In',
    }
    for (const [k, v] of Object.entries(expected)) assert.equal(lead[k], v, `enquiry ${k}`)
    const audited = q.get<{ user_id: number; changes: string }>(
      `SELECT user_id, changes FROM audit_log WHERE entity = 'leads' AND record_id = ? AND action = 'update' ORDER BY id DESC LIMIT 1`,
      leadId,
    )
    assert.ok(audited && Number(audited.user_id) > 0 && audited.changes.includes('Filled in from the new case'), 'the update is audited to the person')

    assert.equal(employmentProfileLabel('self_employed_low_doc'), 'Self-employed (low-doc)')
    assert.equal(employmentProfileLabel('Salaried'), 'Salaried', 'older free-text values show as saved')
    assert.equal(employmentProfileLabel(undefined), 'Salaried')

    await app.close()
  })
  console.log(`PASS: co-applicants (up to ${MAX_CO_APPLICANTS} per case, each with the main applicant's documents for their employment type and residency, step-by-step details written back to the enquiry, 25 MB documents, portal, deals board, studio, older single co-borrower)`)
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
