// The demo's mortgage cases: one at every step from the first call to client care, plus a decline and a cancellation.
// Each is one lead, one application with its papers and bank mail, and one case with the records its step needs.
import { q, type Row } from '../db'
import type { Maker } from './fill'

interface DemoCase {
  key: string
  name: string
  n: number
  stage: string
  seat: 'BW-007' | 'BW-008'
  days: number
  community: string
  building: string
  type: 'Apartment' | 'Villa' | 'Townhouse'
  deal: string
  price: number
  loan: number
  income: number
  job: string
  employer: string
  nationality: string
  residency?: string
  work?: string
  bank?: string
  bankStatus?: string
  rate?: number
  co?: { fullName: string; monthlyIncomeAed: number }
  /** What this case shows. */
  note: string
}

const CASES: DemoCase[] = [
  { key: 'enquiry', name: 'Hannah Weber', n: 101, stage: '01_ENQUIRY', seat: 'BW-008', days: 1, community: 'Dubai Marina', building: 'Marina Crest', type: 'Apartment', deal: 'Non-Resident Purchase', price: 1_900_000, loan: 1_140_000, income: 72_000, job: 'Architect', employer: 'Weber Studio, Berlin', nationality: 'Germany', residency: 'non_resident', work: 'non_resident_salaried', note: 'First call done. Lives abroad, so banks lend up to 60%.' },
  { key: 'eligibility', name: 'Rahul Sharma', n: 102, stage: '02_ELIGIBILITY', seat: 'BW-007', days: 3, community: 'Jumeirah Village Circle', building: 'Garden Heights', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 1_250_000, loan: 1_000_000, income: 26_000, job: 'Accountant', employer: 'Al Noor Trading', nationality: 'India', note: 'Pays AED 3,200 for a car. Check what he can still borrow.' },
  { key: 'banks', name: 'Maria Fernandez', n: 103, stage: '03_PICK_BANKS', seat: 'BW-007', days: 6, community: 'Dubai Hills Estate', building: 'Maple', type: 'Villa', deal: 'Resale Purchase (Secondary)', price: 4_200_000, loan: 3_150_000, income: 58_000, job: 'Hotel manager', employer: 'Seaview Hotels', nationality: 'Spain', co: { fullName: 'Carlos Fernandez', monthlyIncomeAed: 46_000 }, note: 'Two incomes. Three banks compared, they choose this week.' },
  { key: 'papers', name: 'Ahmed Al Suwaidi', n: 104, stage: '04_COLLECT_PAPERS', seat: 'BW-007', days: 9, community: 'Al Barari', building: 'Seventh Heaven', type: 'Villa', deal: 'Resale Purchase (Secondary)', price: 5_500_000, loan: 4_400_000, income: 82_000, job: 'Director', employer: 'Government office', nationality: 'United Arab Emirates', residency: 'uae_national', note: 'Bank statements read. Two papers are still missing.' },
  { key: 'submit', name: 'James Carter', n: 105, stage: '05_SUBMIT', seat: 'BW-008', days: 13, community: 'Business Bay', building: 'Canal Tower', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 2_300_000, loan: 1_725_000, income: 64_000, job: 'Owner', employer: 'Carter Consulting LLC', nationality: 'United Kingdom', work: 'self_employed_full', bank: 'BNK-MASHREQ', bankStatus: 'Bank Revert — Docs Requested', rate: 4.49, note: 'Own company. The bank asks for the audited accounts.' },
  { key: 'hero', name: 'Elena Rossi', n: 106, stage: '06_PRE_APPROVAL', seat: 'BW-007', days: 18, community: 'Downtown Dubai', building: 'Boulevard Point', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 2_800_000, loan: 2_240_000, income: 48_000, job: 'Marketing director', employer: 'Gulf Media Group', nationality: 'Italy', bank: 'BNK-ENBD', bankStatus: 'Pre-Approved', rate: 3.99, note: 'The full example: every paper, the bank mail and the pre-approval.' },
  { key: 'valuation', name: 'Chen Wei', n: 107, stage: '07_VALUATION', seat: 'BW-007', days: 24, community: 'Jumeirah Lake Towers', building: 'Lake Point', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 1_650_000, loan: 1_320_000, income: 39_000, job: 'Engineer', employer: 'Desert Rail', nationality: 'China', bank: 'BNK-FAB', bankStatus: 'Valuation', rate: 4.15, note: 'Valued AED 90,000 below the price: appeal, or pay the difference.' },
  { key: 'fol', name: 'Sara Ibrahim', n: 108, stage: '08_FOL', seat: 'BW-007', days: 30, community: 'Al Furjan', building: 'Quortaj', type: 'Townhouse', deal: 'Resale Purchase (Secondary)', price: 2_600_000, loan: 2_080_000, income: 47_000, job: 'Doctor', employer: 'City Hospital', nationality: 'Egypt', bank: 'BNK-ADCB', bankStatus: 'FOL Issued', rate: 3.85, note: 'The final offer is here and waits for her signature.' },
  { key: 'noc', name: 'David Okafor', n: 109, stage: '09_DEVELOPER_NOC', seat: 'BW-007', days: 38, community: 'Dubai Creek Harbour', building: 'Creek Gate', type: 'Apartment', deal: 'Handover Payment (SOA)', price: 2_100_000, loan: 1_260_000, income: 44_000, job: 'Pilot', employer: 'Gulf Wings', nationality: 'Nigeria', bank: 'BNK-DIB', bankStatus: 'FOL Issued', rate: 4.2, note: 'Handover. The developer checks the service charges before the NOC.' },
  { key: 'transfer', name: 'Nadia Khoury', n: 110, stage: '10_DISBURSAL', seat: 'BW-007', days: 47, community: 'Palm Jumeirah', building: 'Frond Villa', type: 'Villa', deal: 'Resale Purchase (Secondary)', price: 6_800_000, loan: 5_100_000, income: 145_000, job: 'Managing director', employer: 'Khoury Foods', nationality: 'Lebanon', bank: 'BNK-HSBC', bankStatus: 'FOL Issued', rate: 4.05, note: 'Transfer day is the day after tomorrow: cheques and trustee are booked.' },
  { key: 'commission', name: 'Peter Novak', n: 111, stage: '11_COMMISSION', seat: 'BW-007', days: 62, community: 'Arabian Ranches', building: 'Saheel', type: 'Villa', deal: 'Buy-Out (Refinance)', price: 4_500_000, loan: 3_400_000, income: 90_000, job: 'Consultant', employer: 'Novak Advisory', nationality: 'Czech Republic', bank: 'BNK-ADCB', bankStatus: 'Disbursed', rate: 3.79, note: 'Paid out. The bank owes us the commission.' },
  { key: 'care', name: 'Aisha Siddiqui', n: 112, stage: '12_CLIENT_CARE', seat: 'BW-007', days: 1045, community: 'Mudon', building: 'Arabella', type: 'Townhouse', deal: 'Resale Purchase (Secondary)', price: 2_050_000, loan: 1_640_000, income: 41_000, job: 'Teacher', employer: 'Green Valley School', nationality: 'Pakistan', bank: 'BNK-ENBD', bankStatus: 'Disbursed', rate: 3.49, note: 'The fixed rate ends in 52 days: offer a better one before that.' },
  { key: 'declined', name: 'Tom Becker', n: 113, stage: '05_SUBMIT', seat: 'BW-008', days: 21, community: 'Dubai Sports City', building: 'Champions Tower', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 1_100_000, loan: 880_000, income: 23_000, job: 'Sales executive', employer: 'Auto World', nationality: 'Austria', bank: 'BNK-CBD', bankStatus: 'Emailed to Bank', rate: 4.6, note: 'Declined by the first bank, sent to a second one that takes his income.' },
  { key: 'cancelled', name: 'Olga Ivanova', n: 114, stage: '07_VALUATION', seat: 'BW-008', days: 33, community: 'Town Square Dubai', building: 'Zahra', type: 'Apartment', deal: 'Resale Purchase (Secondary)', price: 1_050_000, loan: 840_000, income: 25_000, job: 'Designer', employer: 'Studio Nine', nationality: 'Serbia', bank: 'BNK-RAK', bankStatus: 'Withdrawn', rate: 4.7, note: 'The seller stepped back. What is refunded to the client is on the record.' },
  { key: 'equity', name: 'Khalid Al Mansoori', n: 115, stage: '04_COLLECT_PAPERS', seat: 'BW-008', days: 11, community: 'Mirdif', building: 'Uptown', type: 'Villa', deal: 'Equity Refinance', price: 5_200_000, loan: 2_600_000, income: 96_000, job: 'Business owner', employer: 'Mansoori Transport', nationality: 'United Arab Emirates', residency: 'uae_national', work: 'self_employed_full', note: 'Owns the villa free of a loan and takes money out for his company.' },
]

const PATH = ['01_ENQUIRY', '02_ELIGIBILITY', '03_PICK_BANKS', '04_COLLECT_PAPERS', '05_SUBMIT', '06_PRE_APPROVAL', '07_VALUATION', '08_FOL', '09_DEVELOPER_NOC', '10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE']

const LEAD_STATUS: Record<number, string> = { 1: 'Contacted', 2: 'Eligibility Assessed', 3: 'Proposal Sent' }

export async function fillCases(m: Maker): Promise<void> {
  const { users } = m
  const made: Record<string, { caseId: number; loginId: number; ref: string; party: number; c: DemoCase }> = {}

  for (const c of CASES) {
    await m.step(`case ${c.key}`, async () => {
      const phone = `+971501000${c.n}`
      const email = `${c.name.split(' ')[0]!.toLowerCase()}@client.example`
      const advisor = users[c.seat]!.id
      const order = Number(c.stage.slice(0, 2))
      const residency = c.residency ?? 'expat_resident'
      const work = c.work ?? 'salaried'
      const lead = m.rec('leads', {
        company: c.name, contact_name: c.name, phone, email, whatsapp: phone, status: LEAD_STATUS[order] ?? 'Case Logged In', source: c.n % 3 === 0 ? 'Referral' : c.n % 3 === 1 ? 'betterwaymortgages.ae' : 'Partner Agency Referral', marketing_consent: 'Opted in', owner_id: advisor,
        interest: c.deal.startsWith('Buy-Out') ? 'Buyout / Refinance' : c.deal.startsWith('Equity') ? 'Equity Release' : c.deal.startsWith('Handover') ? 'Handover Finance (SOA)' : c.deal.startsWith('Non') ? 'Non-Resident Purchase' : 'Residential Purchase (Ready)',
        residency, employment_type: work, target_community: c.community, property_value_aed: c.price, est_value: c.loan, monthly_income_aed: c.income, nationality: c.nationality, employer_name: c.employer, job_title: c.job, years_in_job: 4, aecb_status: 'Clean', emirate: 'Dubai', property_type: c.type,
        car_loan_emi_aed: c.key === 'eligibility' ? 3_200 : undefined, notes: c.note,
      })
      m.old('leads', Number(lead.id), c.days + 1)
      m.ref(`lead.${c.key}`, Number(lead.id))
      const party = m.rec('parties', {
        name: c.name, status: order >= 11 ? 'Active' : 'Prospect', is_customer: true, phone, email, advisor_id: advisor, source: 'betterwaymortgages.ae', marketing_consent: 'Opted in', kyc_status: order >= 5 ? 'Verified' : 'Pending', sanctions_status: order >= 5 ? 'Clear' : 'Not screened', risk_rating: 'Low', source_of_funds: work.startsWith('self') ? 'Business income' : 'Salary / employment', contact_person: c.name, address1: `${c.building}, ${c.community}`, city: 'Dubai',
      })
      m.old('parties', Number(party.id), c.days + 1)

      const { caseLogin } = await m.api(c.seat, 'POST', '/api/v1/case-logins', {
        sourceLeadId: Number(lead.id), leadChannel: 'Direct', pipelineStage: PATH[Math.min(order, 4) - 1],
        propertyDetails: { emirate: 'Dubai', community: c.community, projectOrBuilding: c.building, propertyType: c.type, transactionType: c.deal, propertyValueAed: c.price, requestedLoanAed: c.loan, isFirstHome: c.key !== 'equity', isOffPlan: false, tenureYears: 25, preferredBanks: ['Emirates NBD', 'ADCB'], propertyStatus: 'Ready', downPaymentAed: c.price - c.loan },
        mainApplicant: { fullName: c.name, email, workEmail: `${c.name.split(' ')[0]!.toLowerCase()}@employer.example`, phone, nationality: c.nationality, dateOfBirth: `198${c.n % 10}-0${(c.n % 8) + 1}-14`, maritalStatus: c.co ? 'Married' : 'Single', dependents: c.co ? 2 : 0, residency, employmentType: work, employerOrCompanyName: c.employer, jobTitle: c.job, yearsInJob: 4, monthlyIncomeAed: c.income, existingEmisAed: c.key === 'eligibility' ? 3_200 : 0, creditCardLimitsAed: 30_000 },
        coApplicants: c.co ? [{ ...c.co, relationshipToMain: 'Spouse', residency, employmentType: 'salaried' }] : [],
        internalStaffNote: c.note,
      }).then(r => ({ caseLogin: r.caseLogin ?? r.case ?? r }))
      const login = q.get<Row>(`SELECT * FROM case_logins WHERE source_lead_id = ? ORDER BY id DESC LIMIT 1`, lead.id)!
      const ref = String(login.permanent_ref || login.ref_id)
      void caseLogin

      const existing = q.get<Row>(`SELECT id FROM mortgage_cases WHERE permanent_ref = ? AND deleted_at IS NULL`, ref)
      const bank = c.bank ? m.bank(c.bank) : null
      const values: Row = {
        lead_id: lead.id, party_id: party.id, permanent_ref: ref, client_name: c.name, co_borrower_name: c.co?.fullName, has_co_borrower: !!c.co, advisor_id: advisor, team_manager_id: users['BW-003']!.id, ops_manager_id: users['BW-004']!.id, bank_id: bank,
        community_id: m.community(c.community) || null, property_type: c.type, transaction_type: c.deal, residency, employment_profile: work, is_first_home: c.key !== 'equity', is_off_plan: false, property_value_aed: c.price, loan_amount_aed: c.loan, assessed_income_aed: c.income + (c.co?.monthlyIncomeAed ?? 0), tenor_years: 25,
        rate_pct: c.rate, stage: c.stage, bank_status: c.bankStatus === 'Emailed to Bank' ? 'Emailed to Bank' : c.bankStatus ?? 'Prepared', dsa_pct: 1, notes: c.note, dbr_pct: Math.round(((c.loan * 0.0053 + (c.key === 'eligibility' ? 3200 : 0)) / (c.income + (c.co?.monthlyIncomeAed ?? 0))) * 1000) / 10,
      }
      const caseId = Number((existing ? m.change('mortgage_cases', Number(existing.id), values) : m.rec('mortgage_cases', values)).id)
      const since = (o: number) => m.d(-Math.max(0, Math.round(c.days * (1 - (o - 1) / Math.max(order, 1)))))
      m.old('mortgage_cases', caseId, c.days, {
        updated_at: m.at(-Math.min(2, c.days)),
        ...(order >= 5 ? { submitted_date: since(5) } : {}), ...(order >= 6 ? { preapproval_date: since(6) } : {}), ...(order >= 7 ? { valuation_date: since(7) } : {}), ...(order >= 8 ? { fol_date: since(8) } : {}), ...(order >= 11 ? { disbursed_date: c.key === 'care' ? m.d(-1043) : since(10) } : {}),
      })
      m.ref(`case.${c.key}`, caseId)
      m.ref(`login.${c.key}`, Number(login.id))
      m.refs[`bwref.${c.key}`] = ref
      made[c.key] = { caseId, loginId: Number(login.id), ref, party: Number(party.id), c }

      // The steps already done, with the day each was reached.
      const history = PATH.slice(0, order).map((stage, i) => ({ stage, updatedAt: `${since(i + 1)}T0${6 + (i % 3)}:15:00.000Z`, updatedBy: i < 4 ? users[c.seat]!.name : users['BW-004']!.name, note: i === 0 ? `Mortgage Application ${ref} opened` : '' }))
      q.run(`UPDATE case_logins SET pipeline_stage = ?, stage_history_json = ?, created_at = ?, created_date_dubai = ?, updated_at = ? WHERE id = ?`, c.stage, JSON.stringify(history), m.at(-c.days), m.d(-c.days), m.at(-Math.min(1, c.days)), login.id)
      q.run(`UPDATE case_login_notes SET created_at = ? WHERE case_login_id = ?`, m.at(-c.days), login.id)
      // Papers: all in from the bank step on, half of them before that.
      const docs = q.all<Row>(`SELECT id FROM case_login_documents WHERE case_login_id = ? ORDER BY id`, login.id)
      docs.forEach((d, i) => {
        const have = order >= 6 || (order === 5 ? i !== 3 : order === 4 ? i < Math.ceil(docs.length / 2) : false)
        if (have) q.run(`UPDATE case_login_documents SET status = ?, notes = ?, updated_at = ? WHERE id = ?`, order >= 5 ? 'verified' : 'uploaded', 'Sample paper', m.at(-Math.max(1, c.days - 2)), d.id)
      })
    })
  }

  const ops = users['BW-004']!.id
  const get = (k: string) => made[k]!

  await m.step('papers of the example case', async () => {
    const h = get('hero')
    const docs = q.all<Row>(`SELECT id, doc_key, doc_name FROM case_login_documents WHERE case_login_id = ? ORDER BY id LIMIT 3`, h.loginId)
    const { samplePdf } = await import('./fill')
    for (const d of docs) {
      const pdf = await samplePdf(String(d.doc_name), [`Client: ${h.c.name}`, `Case: ${h.ref}`])
      await m.api('BW-007', 'POST', `/api/v1/case-logins/${h.loginId}/documents`, { docId: d.doc_key, fileName: `${String(d.doc_name).replace(/[^\w ]/g, '').slice(0, 40).trim()}.pdf`, mimeType: 'application/pdf', base64: pdf.toString('base64'), notes: 'Sample paper' })
    }
    await m.file('BW-007', { purpose: 'record-file', type: 'case', id: h.caseId, category: 'MOU / Form F' }, 'Form F signed.pdf', [`Buyer: ${h.c.name}`, `Price: AED ${h.c.price.toLocaleString('en-US')}`])
  })

  await m.step('banks and bank mail', async () => {
    const at = (login: number, bankLogin: Row) => m.api('BW-004', 'PATCH', `/api/v1/case-logins/${login}`, { bankLogin })
    const sub = (k: string, bankCode: string, bankName: string, status: string, more: Row = {}) => {
      const r = m.rec('bank_submissions', { mortgage_case_id: get(k).caseId, permanent_ref: get(k).ref, bank_id: m.bank(bankCode), bank_name: bankName, loan_amount_aed: get(k).c.loan, rate_pct: get(k).c.rate, tenor_years: 25, rm_name: 'Relationship manager', rm_email: 'rm@bank.example', status, submitted_at: m.at(-Math.max(1, Math.round(get(k).c.days / 2))), ...more })
      m.old('bank_submissions', Number(r.id), Math.max(1, Math.round(get(k).c.days / 2)))
      m.refs[`submission.${k}`] ??= Number(r.id)
      return Number(r.id)
    }
    sub('hero', 'BNK-ENBD', 'Emirates NBD', 'Pre-Approved', { aip_date: m.d(-2), aip_expiry_date: m.d(58), bank_portal_ref: 'ENBD-77120', conditions: 'Life insurance and a valuation above AED 2.75M.' })
    sub('hero', 'BNK-ADCB', 'ADCB', 'Underwriting', { rate_pct: 4.09 })
    sub('submit', 'BNK-MASHREQ', 'Mashreq Bank', 'Bank Revert — Docs Requested', { conditions: 'Two years of audited accounts.' })
    sub('valuation', 'BNK-FAB', 'First Abu Dhabi Bank', 'Valuation', { aip_date: m.d(-10), aip_expiry_date: m.d(50) })
    sub('fol', 'BNK-ADCB', 'ADCB', 'FOL Issued', { aip_date: m.d(-18), aip_expiry_date: m.d(42) })
    sub('noc', 'BNK-DIB', 'Dubai Islamic Bank', 'FOL Issued')
    sub('transfer', 'BNK-HSBC', 'HSBC UAE', 'FOL Issued')
    sub('commission', 'BNK-ADCB', 'ADCB', 'Disbursed')
    sub('declined', 'BNK-FAB', 'First Abu Dhabi Bank', 'Declined', { conditions: 'Commission income is not counted.' })
    sub('declined', 'BNK-CBD', 'Commercial Bank of Dubai', 'Emailed to Bank')
    sub('cancelled', 'BNK-RAK', 'RAKBANK', 'Withdrawn')
    for (const [k, bankName, status, more] of [
      ['hero', 'Emirates NBD', 'Pre-Approved', { bankPortalRef: 'ENBD-77120', rmName: 'Relationship manager', rmEmail: 'rm@bank.example' }], ['hero', 'ADCB', 'Underwriting', {}], ['submit', 'Mashreq Bank', 'Bank Revert — Docs Requested', {}], ['valuation', 'First Abu Dhabi Bank', 'Valuation', {}],
      ['fol', 'ADCB', 'FOL Issued', { folAmountAed: 2_080_000, folDate: m.d(-1) }], ['noc', 'Dubai Islamic Bank', 'FOL Issued', {}], ['transfer', 'HSBC UAE', 'FOL Issued', {}], ['commission', 'ADCB', 'Disbursed', {}], ['care', 'Emirates NBD', 'Disbursed', {}],
      ['declined', 'First Abu Dhabi Bank', 'Declined', { notes: 'Commission income is not counted.' }], ['declined', 'Commercial Bank of Dubai', 'Emailed to Bank', {}],
    ] as const) await at(get(k).loginId, { bankName, status, appliedAt: m.d(-Math.round(get(k).c.days / 2)), ...more })

    const mail = (k: string, direction: string, bankName: string, subject: string, text: string) => m.api('BW-004', 'POST', `/api/v1/case-logins/${get(k).loginId}/bank-mail`, { direction, bankName, toEmail: 'mortgages@bank.example', fromEmail: 'mortgages@bank.example', fromName: `${bankName} mortgage desk`, subject, body: text })
    await mail('hero', 'OUTBOUND_TO_BANK', 'Emirates NBD', `${get('hero').ref} New application, Elena Rossi`, 'Dear team, please find the complete file. Loan AED 2,240,000 over 25 years.')
    await mail('hero', 'INBOUND_FROM_BANK', 'Emirates NBD', `RE: ${get('hero').ref} Approved in principle`, 'We are pleased to approve the loan in principle for AED 2,240,000 at 3.99%, valid for 60 days.')
    await mail('submit', 'INBOUND_FROM_BANK', 'Mashreq Bank', `RE: ${get('submit').ref} Papers needed`, 'Please send the audited financials for the last two years and the trade licence.')
    await m.api('BW-004', 'PATCH', `/api/v1/case-logins/${get('hero').loginId}`, { addNote: { message: 'Good news: the bank approved your loan in principle. Next is the valuation of the apartment.', clientVisible: true } })
    await m.api('BW-003', 'PATCH', `/api/v1/case-logins/${get('papers').loginId}`, { addNote: { message: 'Salary letter is older than 30 days. Ask for a new one.', clientVisible: false } })
  })

  await m.step('bank statements', async () => {
    const p = get('papers')
    const month = (back: number) => m.d(-back * 30).slice(0, 7)
    const lines = ['Account Name: AHMED AL SUWAIDI', 'Opening Balance 64,200.00']
    let bal = 64_200
    const add = (date: string, text: string, amount: number) => {
      bal += amount
      lines.push(`${date.split('-').reverse().join('/')} ${text} ${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${bal.toLocaleString('en-US', { minimumFractionDigits: 2 })}`)
    }
    for (let i = 6; i >= 1; i--) {
      const mo = month(i)
      add(`${mo}-01`, 'SALARY GOVERNMENT OFFICE', 82_000)
      add(`${mo}-05`, 'AUTO LOAN INSTALMENT', -4_350)
      add(`${mo}-09`, 'CREDIT CARD PAYMENT', -9_800 - i * 210)
      add(`${mo}-14`, 'DEWA BILL', -1_420)
      add(`${mo}-19`, 'TRANSFER TO SAVINGS', -25_000)
      add(`${mo}-24`, 'POS PURCHASE MALL', -6_300 + i * 130)
    }
    const s = await m.api('BW-007', 'POST', `/api/pipeline/cases/${p.caseId}/statements/text`, { bankName: 'Emirates NBD', text: lines.join('\n') })
    m.ref('statement', Number(s.statement?.id ?? s.id ?? q.val(`SELECT MAX(id) FROM statement_analyses`)))
  })

  await m.step('offers compared', async () => {
    const b = get('banks')
    const pr = m.rec('mortgage_proposals', { lead_ref: b.ref, mortgage_case_id: b.caseId, client_name: 'Maria and Carlos Fernandez', advisor_id: users['BW-007']!.id, property_value_aed: b.c.price, loan_amount_aed: b.c.loan, ltv_pct: 75, residency: 'UAE Resident (Expat)', employment: 'Salaried', transaction_type: 'Resale', first_property: true, blind_bank_mode: false, bank_1_id: m.bank('BNK-ENBD'), bank_2_id: m.bank('BNK-ADCB'), bank_3_id: m.bank('BNK-FAB'), lowest_total_cost_aed: 5_240_000, status: 'Sent', sent_at: m.at(-1), notes: 'Three banks, five-year fixed.' })
    m.ref('proposal', Number(pr.id))
    const em = m.rec('client_mandates', { mortgage_case_id: b.caseId, permanent_ref: b.ref, party_id: b.party, client_name: 'Maria Fernandez', co_borrower_name: 'Carlos Fernandez', advisor_id: users['BW-007']!.id, mandate_date: m.d(-5), property_community: b.c.community, property_value_aed: b.c.price, requested_loan_aed: b.c.loan, ltv_pct: 75, kfs_acknowledged: true, status: 'Sent for Signature' })
    m.ref('mandate', Number(em.id))
    m.rec('client_mandates', { mortgage_case_id: get('hero').caseId, permanent_ref: get('hero').ref, party_id: get('hero').party, client_name: 'Elena Rossi', advisor_id: users['BW-007']!.id, mandate_date: m.d(-17), property_community: 'Downtown Dubai', property_value_aed: 2_800_000, requested_loan_aed: 2_240_000, ltv_pct: 80, kfs_acknowledged: true, signed_at: m.at(-16), status: 'Signed' })
    m.rec('esign_requests', { title: 'Client agreement, Fernandez family', document_text: 'The client asks Betterway Mortgages to look for a home loan. No fee is charged to the client.', party_id: b.party, signer_name: 'Maria Fernandez', signer_email: 'maria@client.example', status: 'Sent' })
    for (const [k, type, when, status, text] of [['banks', 'Client Advisory Call', m.at(0, '16:00'), 'Scheduled', ''], ['submit', 'Bank RM Meeting', m.at(1, '11:00'), 'Scheduled', ''], ['transfer', 'DLD Trustee Appointment', m.at(2, '10:30'), 'Scheduled', ''], ['fol', 'FOL Signing', m.at(1, '14:00'), 'Scheduled', ''], ['valuation', 'Valuation Inspection', m.at(-4, '12:00'), 'Completed', 'Access was fine. Report expected in three days.']] as const) {
      m.rec('bank_consultations', { mortgage_case_id: get(k).caseId, party_id: get(k).party, advisor_id: users['BW-007']!.id, consultation_type: type, scheduled_at: when, status, outcome: text, location: type.includes('Trustee') ? 'Trustee office, Al Barsha' : 'Office' })
    }
  })

  await m.step('valuation, final offer, NOC, transfer', () => {
    const v = (k: string, bankCode: string, body: Row) => Number(m.rec('case_valuations', { mortgage_case_id: get(k).caseId, permanent_ref: get(k).ref, bank_submission_id: m.refs[`submission.${k}`] ?? null, bank_id: m.bank(bankCode), valuation_company: 'Independent Valuers', fee_aed: 2_625, contract_price_aed: get(k).c.price, ...body }).id)
    m.ref('valuation.short', v('valuation', 'BNK-FAB', { fee_paid: true, scheduled_date: m.d(-4), report_date: m.d(-1), expiry_date: m.d(89), valued_amount_aed: 1_560_000, ltv_impact_aed: 72_000, status: 'Shortfall — Re-Appeal', notes: 'Three sales in the same tower sent to the bank for the appeal.' }))
    v('hero', 'BNK-ENBD', { fee_paid: true, scheduled_date: m.d(2), status: 'Scheduled' })
    v('fol', 'BNK-ADCB', { fee_paid: true, scheduled_date: m.d(-14), report_date: m.d(-11), expiry_date: m.d(79), valued_amount_aed: 2_620_000, status: 'Accepted' })
    v('transfer', 'BNK-HSBC', { fee_paid: true, scheduled_date: m.d(-28), report_date: m.d(-25), expiry_date: m.d(65), valued_amount_aed: 6_850_000, status: 'Accepted' })

    const f = (k: string, bankCode: string, body: Row) => Number(m.rec('fol_records', { mortgage_case_id: get(k).caseId, permanent_ref: get(k).ref, bank_submission_id: m.refs[`submission.${k}`] ?? null, bank_id: m.bank(bankCode), party_id: get(k).party, approved_loan_aed: get(k).c.loan, rate_pct: get(k).c.rate, tenor_years: 25, ...body }).id)
    m.ref('fol', f('fol', 'BNK-ADCB', { fixed_months: 36, issued_date: m.d(-1), expiry_date: m.d(13), life_ins_assigned: true, property_ins_assigned: false, status: 'Reviewed by Ops', conditions: 'Property insurance before the money is paid.' }))
    f('noc', 'BNK-DIB', { fixed_months: 60, issued_date: m.d(-9), expiry_date: m.d(5), signed_date: m.d(-7), life_ins_assigned: true, property_ins_assigned: true, status: 'Signed by Client' })
    f('transfer', 'BNK-HSBC', { fixed_months: 36, issued_date: m.d(-15), expiry_date: m.d(10), signed_date: m.d(-13), life_ins_assigned: true, property_ins_assigned: true, status: 'Conditions Cleared' })

    const dev = Number(m.rec('developers', { code: 'DEV-CREEK', name: 'Creekside Developments', emirate: 'Dubai', tier: 'Tier-1 Developer', contact_email: 'noc@developer.example', phone: '+971501000701', active: true }).id)
    const dev2 = Number(m.rec('developers', { code: 'DEV-PALM', name: 'Palm Coast Homes', emirate: 'Dubai', tier: 'Master Developer', contact_email: 'noc@coast.example', phone: '+971501000702', active: true }).id)
    m.ref('noc', Number(m.rec('developer_nocs', { mortgage_case_id: get('noc').caseId, permanent_ref: get('noc').ref, developer_id: dev, unit_ref: 'Creek Gate 1204', soa_balance_aed: 1_260_000, service_charges_cleared: false, noc_fee_aed: 1_050, status: 'Service Charges Pending', notes: 'AED 8,400 of service charges is still open.' }).id))
    m.rec('developer_nocs', { mortgage_case_id: get('transfer').caseId, permanent_ref: get('transfer').ref, developer_id: dev2, unit_ref: 'Frond Villa 27', service_charges_cleared: true, noc_fee_aed: 1_575, portal_ref: 'NOC-55121', issued_noc_no: 'PCH-20881', issued_date: m.d(-3), expiry_date: m.d(27), status: 'Verified' })
    m.rec('apl_projects', { code: 'APL-CREEK', title: 'Creek Gate', developer_id: dev, community_id: m.community('Dubai Creek Harbour'), emirate: 'Dubai', completion_status: 'Near Handover', handover_quarter: 'Q1', payment_plan_summary: '60 / 40', approved_banks: 'Emirates NBD, Dubai Islamic Bank, ADCB', max_ltv_pct: 60, avg_price_aed: 2_100_000, service_charge_sqft: 18, active: true })
    m.rec('apl_projects', { code: 'APL-FURJ', title: 'Furjan Gardens', developer_id: dev2, community_id: m.community('Al Furjan'), emirate: 'Dubai', completion_status: 'Off-Plan', handover_quarter: 'Q4', payment_plan_summary: '70 / 30', approved_banks: 'ADCB', max_ltv_pct: 50, avg_price_aed: 1_450_000, service_charge_sqft: 14, active: true })

    const t = get('transfer')
    m.ref('transfer', Number(m.rec('dld_mortgage_filings', { filing_type: 'Trustee Appointment', status: 'Trustee Scheduled', reference_no: 'TR-88120', authority: 'Dubai Land Department', mortgage_case_id: t.caseId, permanent_ref: t.ref, party_id: t.party, advisor_id: users['BW-007']!.id, trustee_office: 'Trustee office, Al Barsha', due_date: m.d(2), fee_amount: 4_200, fee_paid: true, notes: '10:30. Bring the original Emirates IDs.' }).id))
    m.rec('dld_mortgage_filings', { filing_type: 'Mortgage Registration (0.25% + AED 290)', status: 'Prepared', mortgage_case_id: t.caseId, permanent_ref: t.ref, party_id: t.party, due_date: m.d(2), fee_amount: t.c.loan * 0.0025 + 290 })
    m.rec('dld_mortgage_filings', { filing_type: 'Liability Settlement & Release', status: 'Registered', mortgage_case_id: get('commission').caseId, permanent_ref: get('commission').ref, party_id: get('commission').party, registered_date: m.d(-14), fee_amount: 1_290, fee_paid: true })
    for (const [purpose, payee, amount, status, bank] of [['Bank Disbursal Cheque', 'Seller of the villa', t.c.loan, 'Issued', 'HSBC UAE'], ['Borrower Equity Balance', 'Seller of the villa', t.c.price - t.c.loan, 'Verified by Ops', 'Emirates NBD'], ['DLD Transfer Fee', 'Dubai Land Department', t.c.price * 0.04, 'Requested', 'Emirates NBD'], ['Trustee Office Fee', 'Trustee office', 4_200, 'Verified by Ops', 'Emirates NBD']] as const) {
      m.rec('manager_cheques', { mortgage_case_id: t.caseId, permanent_ref: t.ref, bank_id: m.bank('BNK-HSBC'), purpose, issuing_bank: bank, payee_name: payee, payer_name: 'Nadia Khoury', amount_aed: amount, issue_date: status === 'Requested' ? null : m.d(-1), trustee_date: m.d(2), cheque_serial: status === 'Requested' ? '' : `00${4100 + Math.round(amount % 97)}`, status })
    }
    const c = get('care')
    m.ref('reset', Number(m.rec('rate_reset_schedules', { mortgage_case_id: c.caseId, permanent_ref: c.ref, party_id: c.party, bank_id: m.bank('BNK-ENBD'), advisor_id: users['BW-007']!.id, loan_amount_aed: 1_498_000, fixed_rate_pct: 3.49, revert_margin_pct: 1.75, fixed_end_date: m.d(52), alert_date: m.d(-38), current_eibor_3m: 3.9, projected_revert_rate_pct: 5.65, est_monthly_savings_aed: 1_310, status: 'Alert Sent (90 Days)', notes: 'ADCB offers 3.85% for a buyout.' }).id))
    m.rec('rate_reset_schedules', { mortgage_case_id: get('commission').caseId, permanent_ref: get('commission').ref, party_id: get('commission').party, bank_id: m.bank('BNK-ADCB'), advisor_id: users['BW-007']!.id, loan_amount_aed: 3_400_000, fixed_rate_pct: 3.79, revert_margin_pct: 1.5, fixed_end_date: m.d(1080), alert_date: m.d(990), status: 'Monitoring' })
  })

  await m.step('case groups', async () => {
    const h = get('hero')
    const g = (await m.api('BW-003', 'POST', '/api/v1/case-groups', { title: 'Elena Rossi, Downtown', ref: h.ref, leaderId: users['BW-003']!.id, memberIds: [users['BW-007']!.id, ops], note: 'Valuation on Thursday. She travels next week, so the final offer must be signed before Sunday.' })).group
    m.ref('group.hero', Number(g.id))
    await m.api('BW-007', 'POST', `/api/v1/case-groups/${g.id}/updates`, { body: 'The seller gives the valuer the key at 12:00.' })
    await m.api('BW-004', 'POST', `/api/v1/case-groups/${g.id}/updates`, { body: 'The bank confirmed: report within three days.' })
    await m.api('BW-003', 'POST', `/api/v1/case-groups/${g.id}/follow-ups`, { title: 'Send the insurance quotes', assigneeId: users['BW-007']!.id, due: m.d(1) })
    const t = get('transfer')
    const g2 = (await m.api('BW-004', 'POST', '/api/v1/case-groups', { title: 'Transfer day, Palm Jumeirah', ref: t.ref, leaderId: ops, memberIds: [users['BW-007']!.id, users['BW-000']!.id], note: 'Everyone at the trustee office at 10:15.' })).group
    await m.api('BW-004', 'POST', `/api/v1/case-groups/${g2.id}/follow-ups`, { title: 'Collect the last cheque', assigneeId: users['BW-000']!.id, due: m.d(1) })
    m.ref('group.transfer', Number(g2.id))
  })

  await m.step('client questions and disputes', () => {
    const open = m.rec('tickets', { subject: 'When does the valuer come?', type: 'Bank Valuation Query', priority: 'Medium', status: 'Open', mortgage_case_id: get('hero').caseId, customer_id: get('hero').party, assigned_to: users['BW-007']!.id, due_at: m.at(1, '12:00'), description: 'The client asks for the day and who has to be there.' })
    m.ref('ticket', Number(open.id))
    m.rec('tickets', { subject: 'Cannot open the client portal', type: 'Portal Access Issue', priority: 'High', status: 'In progress', mortgage_case_id: get('papers').caseId, customer_id: get('papers').party, assigned_to: users['BW-006']!.id, description: 'New password sent, waiting for the client.' })
    m.rec('tickets', { subject: 'Long wait for an answer', type: 'Client Complaint', priority: 'Urgent', status: 'Resolved', mortgage_case_id: get('declined').caseId, customer_id: get('declined').party, assigned_to: users['BW-003']!.id, description: 'No call for five days.', resolution: 'Called the client, explained the second bank, and a weekly update is agreed.' })
    m.rec('claims', { mortgage_case_id: get('valuation').caseId, claimant_id: get('valuation').party, type: 'Bank Valuation Dispute', status: 'Escalated to Bank', incident_date: m.d(-1), claim_amount: 90_000, description: 'Valued below three sales in the same tower.' })
  })

  await m.step('client identity checks', () => {
    for (const k of ['submit', 'hero', 'valuation', 'fol', 'transfer'] as const) {
      for (const type of ['Emirates ID & Passport verification', 'Sanctions screening (UAE & UN)', 'PEP screening']) m.rec('kyc_checks', { party_id: get(k).party, mortgage_case_id: get(k).caseId, check_type: type, result: 'Pass', checked_on: m.d(-Math.round(get(k).c.days / 2)), expiry_date: m.d(340), checked_by: ops })
    }
    m.rec('kyc_checks', { party_id: get('papers').party, mortgage_case_id: get('papers').caseId, check_type: 'Source of Down Payment & Funds', result: 'Pending', checked_by: ops, notes: 'Waiting for the savings statement.' })
    m.rec('kyc_checks', { party_id: get('equity').party, mortgage_case_id: get('equity').caseId, check_type: 'Trade Licence & 25%+ UBO (Self-Employed)', result: 'Pending', checked_by: ops })
    m.ref('aml', Number(m.rec('aml_reports', { report_type: 'Other goAML report', status: 'Under review', reason: 'Payment from unrelated third party', party_id: get('equity').party, mortgage_case_id: get('equity').caseId, amount: 150_000, transaction_date: m.d(-9), detected_on: m.d(-7), filing_due: m.d(23), narrative: 'A company not on the file paid part of the fees. The client was asked who owns it.' }).id))
  })

  await m.step('cancelled case', () => {
    const c = get('cancelled')
    const w = m.rec('deal_withdrawals', { mortgage_case_id: c.caseId, permanent_ref: c.ref, party_id: c.party, bank_id: m.bank('BNK-RAK'), withdrawing_party: 'Property Seller Cancellation', withdrawal_stage: 'Valuation Stage', amount_paid_by_client: 5_250, forfeited_or_deducted_amount: 2_625, refundable_amount_to_client: 2_625, commission_clawback_amount: 0, agreed_terms_at_payment: 'The bank fee is lost once the valuer has been. The rest is paid back.', situation_and_reason: 'The seller took a higher cash offer two days after the valuation.' })
    q.run(`UPDATE deal_withdrawals SET requested_by = ?, manager_reviewed_by = ?, manager_reviewed_at = ?, status = 'Pending Owner Approval' WHERE id = ?`, users['BW-008']!.id, users['BW-003']!.id, m.at(-1), w.id)
    m.ref('withdrawal', Number(w.id))
  })

  void ops
}
