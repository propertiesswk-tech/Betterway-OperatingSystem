// The demo's office: money, approvals, licences, papers, lists, chat, meetings, visits, learning, automations.
import { q, type Row } from '../db'
import { storage } from '../integrations/storage'
import { nowIso } from '../util'
import { samplePdf, type Maker } from './fill'
import { STAFF } from './fill-people'

export async function fillOffice(m: Maker): Promise<void> {
  const { users, day } = m
  const lastMonth = m.d(-Number(day.slice(8, 10))).slice(0, 7)
  const id = (table: string) => Number(q.val(`SELECT MAX(id) FROM ${table}`))

  await m.step('commissions', async () => {
    const add = async (seat: string, k: string, bankCode: string, loan: number, price: number, more: Row = {}) => {
      const r = await m.api('BW-001', 'POST', '/api/commissions', { advisor_id: users[seat]!.id, mortgage_case_id: m.refs[`case.${k}`], bank_id: m.bank(bankCode), loanAmountAed: loan, propertyPriceAed: price, bankDsaPct: 1, thirdPartySplitPct: 0, advisorSplitPct: 40, source_type: 'Bank DSA', transaction_date: m.d(-14), ...more })
      return Number(r.commission?.id ?? r.id ?? id('agent_commissions'))
    }
    const a = await add('BW-007', 'commission', 'BNK-ADCB', 3_400_000, 4_500_000, { source_type: 'Buyout / Refinance' })
    m.ref('commission.open', a)
    const paid = await add('BW-007', 'care', 'BNK-ENBD', 1_640_000, 2_050_000, { transaction_date: m.d(-40) })
    await m.api('BW-001', 'POST', `/api/commissions/${paid}/approve`, {})
    await m.api('BW-001', 'POST', `/api/commissions/${paid}/pay`, { reference: 'TRF-30118' })
    const approved = await add('BW-007', 'transfer', 'BNK-HSBC', 5_100_000, 6_800_000, { transaction_date: m.d(-2) })
    await m.api('BW-001', 'POST', `/api/commissions/${approved}/approve`, {})
  })

  await m.step('commission slip', async () => {
    const { lines } = await m.api('BW-005', 'GET', `/api/hr-desk/commissions?employeeId=${users['BW-007']!.emp}&from=${m.d(-60)}&to=${day}`)
    const keys = (lines ?? []).map((l: Row) => l.key).filter(Boolean)
    if (!keys.length) throw new Error('no commission lines')
    const r = await m.api('BW-005', 'POST', '/api/hr-desk/documents', { kind: 'Commission slip', employeeId: users['BW-007']!.emp, from: m.d(-60), to: day, lineKeys: keys, adjustments: [], note: 'Paid with the salary.' })
    m.ref('hrdoc.slip', Number(r.document?.id ?? id('hr_documents')))
  })

  await m.step('salaries', async () => {
    const emps = STAFF.map(s => users[s]!.emp)
    await m.api('BW-005', 'PUT', `/api/v1/salaries/${lastMonth}/${users['BW-007']!.emp}`, { lines: [{ label: 'Bonus', amountAed: 1_000 }], commissionIds: [], method: 'Bank salary file (WPS)', note: 'Best month of the year' })
    await m.api('BW-001', 'POST', `/api/v1/salaries/${lastMonth}/approve`, { employeeIds: emps })
    await m.api('BW-001', 'POST', `/api/v1/salaries/${lastMonth}/pay`, { employeeIds: emps.slice(0, 5), paidOn: day, reference: 'WPS-0412' })
  })

  await m.step('staff expenses', async () => {
    const claim = async (seat: string, body: Row) => {
      const r = await m.api(seat, 'POST', '/api/v1/expenses', { date: m.d(-3), ...body })
      return Number(r.expense?.id ?? r.id ?? id('expenses'))
    }
    m.ref('expense.waiting', await claim('BW-007', { category: 'Fuel', description: 'Visits in Al Furjan and Mudon', amount: 145 }))
    const b = await claim('BW-008', { category: 'Client Meeting', description: 'Coffee with two buyers', amount: 86.5 })
    await m.api('BW-001', 'POST', `/api/v1/expenses/company/${b}/approve`, { note: '' })
    const c = await claim('BW-004', { category: 'Travel', description: 'Taxi to the trustee office', amount: 62 })
    await m.api('BW-001', 'POST', `/api/v1/expenses/company/${c}/reject`, { note: 'Please add the receipt and send it again.' })
    const to = await m.api('BW-007', 'POST', '/api/v1/expenses', { date: m.d(-2), category: 'Meals', description: 'Lunch I paid for both of us', amount: 54, claimFrom: users['BW-003']!.id })
    void to
    await m.api('BW-000', 'POST', '/api/finance/petty-cash', { amount_aed: 2_000, entry_type: 'IN', vendor: 'Bank', description: 'Cash from the bank' })
    await m.api('BW-000', 'POST', '/api/finance/petty-cash', { amount_aed: 118, entry_type: 'OUT', vendor: 'Corner shop', description: 'Water and coffee' })
  })

  await m.step('invoices, bills and bank', async () => {
    const vat = Number(q.val(`SELECT id FROM vat_codes ORDER BY CASE WHEN code LIKE '%5%' OR name LIKE '%5%' THEN 0 ELSE 1 END, id LIMIT 1`))
    const code = (c: string) => Number(q.val(`SELECT id FROM charge_codes WHERE code = ?`, c))
    const bankParty = m.refs['party.bank']!
    const inv = await m.api('BW-000', 'POST', '/api/e/invoices', { status: 'Posted', invoice_type: 'BANK_DSA', doc_type: 'Tax Invoice', party_id: bankParty, mortgage_case_id: m.refs['case.commission'], bank_id: m.bank('BNK-ADCB'), invoice_date: m.d(-12), due_date: m.d(18), currency: 'AED', reference: 'Commission, buyout Arabian Ranches', children: { lines: [{ charge_code_id: code('DSA-BUY'), description: 'Commission 1% of AED 3,400,000', qty: 1, rate: 34_000, vat_code_id: vat, vat_pct: 5 }] } })
    const invId = Number(inv.id ?? inv.record?.id ?? inv.row?.id ?? id('invoices'))
    m.ref('invoice', invId)
    const lateInv = await m.api('BW-000', 'POST', '/api/e/invoices', { status: 'Posted', invoice_type: 'BANK_DSA', doc_type: 'Tax Invoice', party_id: bankParty, mortgage_case_id: m.refs['case.care'], bank_id: m.bank('BNK-ENBD'), invoice_date: m.d(-58), due_date: m.d(-28), currency: 'AED', reference: 'Commission, late', children: { lines: [{ charge_code_id: code('DSA-RES'), description: 'Commission 1% of AED 1,640,000', qty: 1, rate: 16_400, vat_code_id: vat, vat_pct: 5 }] } })
    const late = Number(lateInv.id ?? id('invoices'))
    const draft = await m.api('BW-000', 'POST', '/api/finance/custom-invoices', { doc_type: 'Tax Invoice', bill_to_company: 'HSBC UAE', bill_to_email: 'mortgages@bank.example', invoice_date: day, due_date: m.d(30), currency: 'AED', status: 'Draft', lines: [{ description: 'Mortgage commission, Palm Jumeirah', qty: 1, unitPrice: 51_000, vatApplicable: true }] })
    m.ref('custominvoice', Number(draft.invoice?.id ?? draft.id ?? id('custom_invoices')))
    const vendor = m.rec('parties', { name: 'Office Landlord LLC', status: 'Active', is_vendor: true, phone: '+971501000801', email: 'rent@landlord.example' })
    await m.api('BW-000', 'POST', '/api/e/bills', { status: 'Posted', vendor_id: vendor.id, vendor_invoice_no: 'RENT-Q1', bill_date: m.d(-8), due_date: m.d(7), currency: 'AED', children: { lines: [{ description: 'Office rent, first quarter', qty: 1, rate: 32_500, vat_code_id: vat, vat_pct: 5 }] } })
    await m.api('BW-000', 'POST', '/api/finance/bank-import', { bank_account_id: 1, csv: ['Date,Description,Amount', `${m.d(-9)},COMMISSION ADCB,35700`, `${m.d(-7)},OFFICE RENT,-34125`, `${m.d(-5)},TELECOM,-1260`, `${m.d(-2)},COMMISSION EMIRATES NBD,17220`].join('\n') })
    await m.api('BW-000', 'POST', '/api/finance/expenses', { amount_aed: 240, vendor: 'Print shop', payment_mode: 'Corporate Card', category: 'Marketing', description: 'Brochures for the seminar', expense_date: m.d(-4) })
    // The first invoice is paid in full, the late one in part, and the phone company was paid.
    await m.api('BW-000', 'POST', '/api/e/receipts', { party_id: bankParty, receipt_date: m.d(-9), method: 'Bank transfer', bank_account_id: 1, currency: 'AED', amount: 35_700, reference: 'COMMISSION ADCB', children: { allocations: [{ invoice_id: invId, amount: 35_700 }] } })
    await m.api('BW-000', 'POST', '/api/e/receipts', { party_id: bankParty, receipt_date: m.d(-2), method: 'Bank transfer', bank_account_id: 1, currency: 'AED', amount: 10_000, reference: 'COMMISSION EMIRATES NBD, FIRST PART', children: { allocations: [{ invoice_id: late, amount: 10_000 }] } })
    const telecom = m.rec('parties', { name: 'City Telecom', status: 'Active', is_vendor: true, phone: '+971501000802', email: 'billing@telecom.example' })
    const phoneBill = await m.api('BW-000', 'POST', '/api/e/bills', { vendor_id: telecom.id, vendor_invoice_no: 'TEL-77120', bill_date: m.d(-20), due_date: m.d(-5), currency: 'AED', status: 'Posted', children: { lines: [{ description: 'Phone lines and internet', qty: 1, rate: 1_200, vat_code_id: vat, vat_pct: 5 }] } })
    await m.api('BW-000', 'POST', '/api/e/payments', { vendor_id: telecom.id, payment_date: m.d(-5), method: 'Bank transfer', bank_account_id: 1, currency: 'AED', amount: 1_260, reference: 'TELECOM', children: { allocations: [{ bill_id: Number(phoneBill.id ?? id('bills')), amount: 1_260 }] } })
    m.rec('fixed_assets', { name: 'Laptop, sales desk', category: 'IT Hardware', assigned_to_id: users['BW-007']!.emp, cost: 5_400, purchase_date: m.d(-200), useful_life_years: 3, active: true })
    m.rec('fixed_assets', { name: 'Reception screen', category: 'Office Equipment', cost: 2_900, purchase_date: m.d(-90), useful_life_years: 4, active: true })
    m.rec('procurement_requests', { title: 'Second phone line for reception', category: 'Laptop / Phone / SIM', requester_id: users['BW-000']!.id, amount: 1_800, status: 'Submitted', notes: 'The line is busy in the morning.' })
    m.rec('exchange_rates', { currency: 'EUR', rate_date: day, rate: 3.98, source: 'Entered by hand' })
    m.rec('agent_targets', { user_id: users['BW-007']!.id, period: day.slice(0, 7), metric: 'Disbursed Volume (AED)', target: 8_000_000 })
    m.rec('agent_targets', { user_id: users['BW-008']!.id, period: day.slice(0, 7), metric: 'Calls Logged', target: 400 })
  })

  await m.step('approvals of the Owners', async () => {
    const w = await m.api('BW-001', 'POST', '/api/owner-suite/withdrawals', { amount_aed: 40_000, reason: 'Owner draw for the quarter' })
    void w
    await m.api('BW-000', 'POST', '/api/seal-approvals', { document_title: 'Letter to the free zone', reason: 'Renewal of the office lease', recipient_name: 'Free zone authority', source_type: 'Letter' })
    m.ref('approval', Number(q.val(`SELECT id FROM owner_approvals WHERE status = 'PENDING' ORDER BY id DESC LIMIT 1`)))
    // Something someone wants deleted: the Owners see what it is and why, and decide.
    const dup = m.rec('leads', { company: 'Marcus Lindqvist', contact_name: 'Marcus Lindqvist', phone: '+971501000299', status: 'New', source: 'WhatsApp', owner_id: users['BW-007']!.id })
    await m.api('BW-000', 'DELETE', `/api/e/leads/${dup.id}`, { reason: 'Entered twice, the other one is up to date' })
    m.rec('universal_approvals', { title: 'Raise for Yousef from next month', workflow_type: 'HR Offer / Salary Revision', risk_level: 'High – Dual-Owner Required', approval_mode: 'Dual-Owner 2-of-2', step1_approver_id: users['BW-001']!.id, step2_approver_id: users['BW-002']!.id, supporting_evidence: 'Six transfers in three months. AED 1,000 more basic salary.' })
    m.rec('master_change_requests', { entity: 'banks', action: 'update', record_id: m.bank('BNK-ADCB'), record_label: 'ADCB', payload_json: { phone: '+971501000302' }, reason: 'The bank has a new number for brokers' })
  })

  await m.step('owner desks', async () => {
    await m.api('BW-001', 'POST', '/api/privacy-fast-track', { client_name: 'Private buyer', property_label: 'Penthouse, Bluewaters', community: 'Bluewaters Island', deal_type: 'Purchase', deal_value_aed: 14_500_000, loan_amount_aed: 7_000_000 })
    const d = await m.api('BW-001', 'POST', '/api/owner-suite/closing-dossiers', { title: 'Palm Jumeirah transfer', client_name: 'Nadia Khoury', mortgage_case_id: m.refs['case.transfer'], community: 'Palm Jumeirah', building_or_project: 'Frond Villa', unit_no: '27', property_price_aed: 6_800_000, loan_amount_aed: 5_100_000, trustee_date: m.d(2) })
    const did = Number(d.dossier?.id ?? d.id ?? id('closing_forensic_dossiers'))
    m.ref('dossier', did)
    await m.api('BW-001', 'POST', `/api/owner-suite/closing-dossiers/${did}/cheques`, { purpose: 'Seller', payee_name: 'Seller of the villa', amount_aed: 1_700_000, cheque_no: '004112', bank_name: 'Emirates NBD' })
    await m.api('BW-001', 'PUT', '/api/owner-suite/next-day-plan', { priorities: ['Transfer day: check the last cheque', 'Decide on the report about follow-ups', 'Approve the salaries that are left'], blockers: 'One valuation is below the price', executiveNote: 'A good week: two loans paid out.' })
  })

  await m.step('licences and deadlines', () => {
    const item = (body: Row) => m.rec('compliance_items', { owner_id: users['BW-005']!.id, renewal_lead_days: 60, ...body })
    m.ref('licence', Number(item({ type: 'DED Trade Licence', name: 'Trade licence', reference_no: 'TL-880012', authority: 'Dubai Economy and Tourism', status: 'Active', issue_date: m.d(-291), expiry_date: m.d(74), annual_cost: 14_500 }).id))
    item({ type: 'CBUAE / Mortgage Brokerage Approval', name: 'Mortgage broker approval', reference_no: 'MB-2201', authority: 'Central Bank of the UAE', status: 'Active', issue_date: m.d(-100), expiry_date: m.d(265) })
    item({ type: 'Office Tenancy Contract', name: 'Office lease', reference_no: 'TC-5541', authority: 'Dubai Land Department', status: 'Active', expiry_date: m.d(19), annual_cost: 130_000 })
    item({ type: 'Professional Indemnity Insurance', name: 'Liability insurance', status: 'To obtain', authority: 'Insurer', notes: 'Two quotes received' })
    item({ type: 'VAT Registration (FTA)', name: 'VAT registration', reference_no: '100000000000003', authority: 'Federal Tax Authority', status: 'Active' })
    m.rec('licence_activities', { activity_en: 'Mortgage Broker', activity_ar: 'وسيط رهن عقاري', status: 'Active', covers: 'Home loans for buyers and owners', authority: 'Dubai Economy and Tourism' })
    m.rec('compliance_filings', { type: 'VAT return', period: 'Last quarter', due_date: m.d(26), status: 'Upcoming', amount: 8_950 })
    m.rec('compliance_filings', { type: 'UBO register review', period: day.slice(0, 4), due_date: m.d(40), status: 'Upcoming' })
    m.rec('compliance_cases', { title: 'Client numbers sent from a private phone', case_category: 'Personal WhatsApp Diversion', source_type: 'Supervisor Escalation', severity: 'High', subject_user_id: users['BW-008']!.id, evidence_summary: 'A client forwarded a chat from a private number.' })
    m.rec('compliance_exceptions', { rule: 'Papers older than 30 days', severity: 'Warning', message: 'The salary letter is older than the bank accepts.', link_entity: 'mortgage_cases', link_id: m.refs['case.papers'], link_label: 'Ahmed Al Suwaidi', status: 'Open', detected_at: m.at(-1) })
    m.rec('corporate_governance_items', { title: 'Payments above AED 25,000 need both Owners', category: 'Signature Authority', owner_id: users['BW-001']!.id, authority_limit: 25_000, effective_date: m.d(-200), status: 'Active', version_no: 1, description: 'Below that amount one Owner is enough.' })
    m.rec('corporate_governance_items', { title: 'What we do when the internet is down', category: 'BCP', status: 'Draft', version_no: 1, description: 'Work goes on from phones; the app keeps check-ins until it is back.' })
    m.rec('dr_exercises', { title: 'Restore the backup of last night', exercise_type: 'Backup Restore Verification', target_rto_minutes: 60, actual_rto_minutes: 34, checksum_verified: true, status: 'Passed – Verified', conducted_by: users['BW-006']!.id, conducted_at: m.at(-18), evidence_report: 'Restored to a separate place and compared the number of records.' })
  })

  await m.step('papers of the company and of staff', async () => {
    const add = (body: Row) => m.api('BW-005', 'POST', '/api/v1/company-vault/docs', body)
    await add({ scope: 'company', doc_key: 'det_trade_licence', title: 'Trade licence', category: 'Licence', doc_number: 'TL-880012', issuing_authority: 'Dubai Economy and Tourism', issue_date: m.d(-291), expiry_date: m.d(74), status: 'verified' })
    await add({ scope: 'company', doc_key: 'office_commercial_lease', title: 'Office lease', category: 'Office', doc_number: 'TC-5541', issuing_authority: 'Dubai Land Department', expiry_date: m.d(19), status: 'verified' })
    await add({ scope: 'company', doc_key: 'fta_vat_trn', title: 'VAT certificate', category: 'Tax', doc_number: '100000000000003', issuing_authority: 'Federal Tax Authority', status: 'verified' })
    await add({ scope: 'company', doc_key: 'moa_aoa', title: 'Memorandum of association', category: 'Company', status: 'pending', notes: 'Scan needed' })
    for (const seat of ['BW-007', 'BW-008', 'BW-004']) {
      const late = seat === 'BW-008'
      await add({ scope: 'staff', staff_user_id: users[seat]!.id, doc_key: 'passport_copy', title: 'Passport copy', category: 'Identity', doc_number: `X00${users[seat]!.emp}441`, expiry_date: m.d(700), status: 'verified' })
      await add({ scope: 'staff', staff_user_id: users[seat]!.id, doc_key: 'uae_residence_visa', title: 'Residence visa', category: 'Identity', expiry_date: m.d(late ? 18 : 120), status: late ? 'pending' : 'verified', notes: late ? 'Medical is booked' : '' })
    }
  })

  await m.step('chat', async () => {
    const ids = (seats: string[]) => seats.map(s => users[s]!.id)
    const make = async (seat: string, title: string, kind: string, seats: string[], description = '') => {
      const r = await m.api(seat, 'POST', '/api/chat/threads', { title, kind, description, memberIds: ids(seats) })
      return Number(r.thread?.id ?? r.id ?? id('chat_threads'))
    }
    const say = async (thread: number, seat: string, minutesAgo: number, text: string) => {
      await m.api(seat, 'POST', `/api/chat/threads/${thread}/messages`, { body: text })
      const mid = id('chat_messages')
      q.run(`UPDATE chat_messages SET created_at = ? WHERE id = ?`, new Date(Date.now() - minutesAgo * 60_000).toISOString(), mid)
      return mid
    }
    const sales = await make('BW-003', 'Sales team', 'group', ['BW-007', 'BW-008'], 'Leads, numbers and good news')
    m.ref('chat.sales', sales)
    await say(sales, 'BW-003', 190, 'Good morning. 24 numbers from the seminar are on your lists.')
    await say(sales, 'BW-007', 176, 'Thanks. Two already want a call this afternoon.')
    const good = await say(sales, 'BW-007', 35, 'Elena Rossi is approved in principle at Emirates NBD!')
    await m.api('BW-003', 'POST', `/api/chat/messages/${good}/react`, { emoji: '👏' })
    await m.api('BW-008', 'POST', `/api/chat/messages/${good}/react`, { emoji: '🎉' })
    const dm = await make('BW-003', '', 'dm', ['BW-008'])
    m.ref('chat.dm', dm)
    await say(dm, 'BW-003', 120, 'Hi Grace, can you call the six website leads before lunch?')
    await say(dm, 'BW-008', 64, 'Yes, I start now.')
    const all = await make('BW-001', 'Everyone', 'channel', ['BW-002', 'BW-000', 'BW-003', 'BW-004', 'BW-005', 'BW-006', 'BW-007', 'BW-008'], 'News for the whole office')
    await say(all, 'BW-001', 1500, 'Well done this week. Two loans were paid out.')
    await say(all, 'BW-005', 300, 'Please add your health insurance card to your papers by Thursday.')
    const pro = await make('BW-004', 'Bank desk', 'group', ['BW-007', 'BW-000'], 'Files at the banks')
    await say(pro, 'BW-004', 50, 'The valuation for Jumeirah Lake Towers is AED 90,000 short. I am sending three sales to the bank.')
  })

  await m.step('meetings and calls', async () => {
    const meet = (seat: string, title: string, at: string, seats: string[], notes = '') => m.api(seat, 'POST', '/api/v1/meetings', { title, status: 'scheduled', scheduledAt: at, participants: [seat, ...seats].map(s => users[s]!.name), notes })
    await meet('BW-003', 'Morning meeting, sales', m.at(1, '09:45'), ['BW-007', 'BW-008'], 'Plans, numbers, open follow-ups')
    await meet('BW-001', 'Owners and managers', m.at(3, '15:00'), ['BW-002', 'BW-003', 'BW-004', 'BW-005'], 'Month in numbers')
    const call = (from: string, to: string, days: number, hhmm: string, kind: string, status: string, sec: number) => {
      const at = m.at(days, hhmm)
      if (Date.parse(at) > Date.now()) return
      const room = `demo-${from}-${to}-${days}-${hhmm.replace(':', '')}`
      q.insert(
        `INSERT INTO video_calls(entity, record_id, room, url, created_by, created_at, title, kind, status, caller_name, callee_id, callee_name, is_group, invitees_json, joined_json, answered_at, ended_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        'users', users[to]!.id, room, '', users[from]!.id, at, `Call with ${users[to]!.name}`, kind, status, users[from]!.name, users[to]!.id, users[to]!.name, 0, JSON.stringify([users[to]!.id]), JSON.stringify(sec ? [users[from]!.id, users[to]!.id] : [users[from]!.id]), sec ? at : null, new Date(Date.parse(at) + Math.max(sec, 30) * 1000).toISOString(), at,
      )
    }
    call('BW-003', 'BW-007', -1, '11:20', 'voice', 'ended', 312)
    call('BW-004', 'BW-007', -1, '14:05', 'video', 'ended', 640)
    call('BW-007', 'BW-003', 0, '09:35', 'voice', 'missed', 0)
  })

  await m.step('visits', async () => {
    // A visit from start to end, moved to the day and the hours it is meant to have.
    const visit = async (seat: string, place: string, purpose: string, outcome: string, from: { lat: number; lng: number }, to: { lat: number; lng: number }, back: number, hours: [string, string, string, string]) => {
      const { session } = await m.phone(seat, '/api/field-gps/start', { assigned_location: place, purpose }, from)
      const sid = Number(session.id)
      await m.phone(seat, `/api/field-gps/${sid}/ping`, {}, { lat: (from.lat + to.lat) / 2, lng: (from.lng + to.lng) / 2 })
      await m.phone(seat, `/api/field-gps/${sid}/arrive`, {}, to, true)
      await m.phone(seat, `/api/field-gps/${sid}/complete`, { outcome_notes: outcome }, { lat: to.lat + 0.00021, lng: to.lng + 0.00013 })
      const date = m.workday(back)
      const at = hours.map(h => new Date(`${date}T${h}:00+04:00`).toISOString())
      q.all<Row>(`SELECT id, points_json FROM duty_location_batches WHERE field_session_id = ? ORDER BY id`, sid).forEach((p, n) => {
        const points = JSON.parse(String(p.points_json)) as Row[]
        q.run(`UPDATE duty_location_batches SET points_json = ?, recorded_at = ?, received_at = ? WHERE id = ?`, JSON.stringify(points.map(x => ({ ...x, at: at[n] }))), at[n], at[n], p.id)
      })
      q.run(
        `UPDATE field_sessions SET duty_date = ?, scheduled_start = ?, started_at = ?, arrived_at = ?, ended_at = ?, created_at = ?, updated_at = ?, last_location_at = ?, review_reasons = '' WHERE id = ?`,
        date, at[0], at[0], at[2], at[3], at[0], at[3], at[3], sid,
      )
      return sid
    }
    const good = await visit('BW-007', 'Trustee office, Al Barsha', 'Trustee office or Land Department', 'Appointment confirmed for 10:30.', { lat: 25.23571, lng: 55.31182 }, { lat: 25.11391, lng: 55.19713 }, 1, ['14:00', '14:15', '14:35', '15:20'])
    q.run(`UPDATE field_sessions SET review_status = 'Verified', reviewed_by = ?, reviewed_at = ? WHERE id = ?`, users['BW-003']!.id, m.at(-1, '16:05'), good)
    m.ref('visit', good)
    // One that the manager has to look at: in and out within a minute.
    const odd = await visit('BW-008', 'Bank branch, Business Bay', 'Bank meeting', 'Papers handed over.', { lat: 25.23566, lng: 55.31177 }, { lat: 25.18622, lng: 55.27841 }, 2, ['11:05', '11:20', '11:34', '11:35'])
    q.run(`UPDATE field_sessions SET review_status = 'Pending Human Review', review_reasons = 'Less than two minutes at the place' WHERE id = ?`, odd)
    m.ref('visit.odd', odd)
    const live = await m.phone('BW-008', '/api/field-gps/start', { assigned_location: 'Sales centre, Town Square', purpose: 'Client meeting' }, { lat: 25.00834, lng: 55.29392 })
    m.ref('visit.live', Number(live.session.id))
    await m.api('BW-007', 'POST', '/api/v1/field-reports', { reportType: 'Bank / Client Meeting', visitDate: m.workday(1), community: 'Al Barsha', buildingOrProject: 'Trustee office', metPersonName: 'Desk officer', metPersonRole: 'Trustee', mortgageCaseId: m.refs['case.transfer'], loanAmountAed: 5_100_000, outcome: 'Follow-Up Pending', nextActionDate: m.d(2), forensicNotes: 'Room and time are booked. All parties bring the original Emirates ID.', gpsLat: '25.1139', gpsLng: '55.1971', gpsAccuracyM: 9, photos: [] })
  })

  await m.step('bank forms', async () => {
    for (const [code, bank, title] of [['emirates-nbd', 'Emirates NBD', 'Home loan application'], ['adcb', 'ADCB', 'Home finance application'], ['mashreq', 'Mashreq Bank', 'Mortgage application']] as const) {
      const pdf = await samplePdf(`${bank}: ${title}`, ['Name', 'Employer', 'Monthly income', 'Property', 'Loan amount', 'Signature'])
      const now = nowIso()
      const form = q.insert(`INSERT INTO bank_forms(bank_code, bank_name, title, created_by, created_at, updated_at, version, check_status, check_note, last_checked_at, last_changed_at, file_name, size) VALUES (?,?,?,?,?,?,1,'downloaded','Uploaded',?,?,?,?)`, code, bank, title, users['BW-004']!.id, now, now, now, now, `${title}.pdf`, pdf.length)
      const stored = await storage.putObject(`bank-forms/${code}/${form}/v1-form.pdf`, pdf, 'application/pdf')
      q.run(`UPDATE bank_forms SET stored_name = ? WHERE id = ?`, stored.key, form)
      q.run(`INSERT INTO bank_form_versions(form_id, version, stored_name, file_name, size, source, created_by, created_at) VALUES (?,1,?,?,?,'upload',?,?)`, form, stored.key, `${title}.pdf`, pdf.length, users['BW-004']!.id, now)
      m.refs.bankform ??= form
    }
  })

  await m.step('letters, documents and sheets', async () => {
    const w = await m.api('BW-000', 'POST', '/api/utilities/word', { title: 'Letter to the bank', html_content: '<h2>Request for a liability letter</h2><p>Dear team,</p><p>please prepare the liability letter for our client. The client signed the request today.</p><p>Kind regards</p>', include_letterhead: true })
    m.ref('word', Number(w.document?.id ?? w.doc?.id ?? w.id ?? id('word_documents')))
    await m.api('BW-007', 'POST', '/api/utilities/amortization', { title: 'Elena Rossi, 25 years', sheet: { loanAmountAed: 2_240_000, ratePct: 3.99, tenorYears: 25 } })
    const tpl = q.get<Row>(`SELECT id, title FROM doc_templates WHERE active = 1 ORDER BY id LIMIT 1`)
    if (tpl) m.ref('generated', Number(m.rec('generated_docs', { title: `${tpl.title}, Elena Rossi`, category: 'Application & Bank Submission', status: 'Issued', template_id: tpl.id, mortgage_case_id: m.refs['case.hero'], orientation: 'Portrait', letterhead: true, doc_date: day, content: '<p>Prepared for Elena Rossi.</p>' }).id))
    m.rec('email_outbox', { from_addr: 'office@demo-betterway.example', to_addr: 'elena@client.example', subject: 'Your approval in principle', body: 'Dear Elena, the bank approved your loan in principle.', status: 'Not configured' })
  })

  await m.step('own lists', async () => {
    const l = await m.api('BW-000', 'POST', '/api/lists', {
      name: 'Keys of the office', description: 'Who has which key', section_key: 'operations', visible_to: 'staff',
      fields: [{ key: 'key_name', label: 'Key', type: 'text', required: true }, { key: 'holder', label: 'Who has it', type: 'text' }, { key: 'given_on', label: 'Given on', type: 'date' }, { key: 'returned', label: 'Returned', type: 'yes_no' }],
    })
    const key = String(l.key ?? l.list?.key ?? q.val(`SELECT list_key FROM custom_lists ORDER BY id DESC LIMIT 1`))
    m.ref('list.keys', id('custom_lists'))
    for (const [k, who, on, back] of [['Main door 1', 'Priya Menon', -200, false], ['Main door 2', 'Daniel Brooks', -120, false], ['Archive room', 'Fatima Rahman', -40, true]] as const) await m.api('BW-000', 'POST', `/api/lists/${key}/rows`, { data: { key_name: k, holder: who, given_on: m.d(on), returned: back } })
  })

  await m.step('home: notes', async () => {
    await m.api('BW-003', 'POST', '/api/home/notes', { title: 'Seminar on Saturday', body: 'Yousef takes the desk from 10:00, Grace from 13:00.', color: 'yellow', pinned: true, broadcast: true })
    await m.api('BW-007', 'POST', '/api/home/notes', { title: 'Ask about', body: 'Insurance for Sara, parking for the Palm villa.', color: 'blue' })
  })

  await m.step('handover', async () => {
    await m.api('BW-007', 'POST', '/api/work/shift-handovers', { toUserId: users['BW-008']!.id, note: 'I am at the trustee office from 10:00. If Chen Wei calls: the appeal is with the bank, answer on Monday.' })
    await m.api('BW-004', 'POST', '/api/work/shift-handovers', { toUserId: users['BW-007']!.id, note: 'The valuer calls you when he is at the gate.' })
  })

  await m.step('automations and follow-up plans', async () => {
    await m.api('BW-001', 'POST', '/api/automations', { name: 'New website lead: call within the hour', entity: 'leads', trigger: 'Record created', field: 'source', operator: 'equals', value: 'betterwaymortgages.ae', action: 'Create follow-up task', assignee_id: users['BW-003']!.id, message: 'Call the new lead', due_days: 0, active: false })
    const rule = id('automation_rules')
    m.rec('workflow_runs', { label: 'New website lead: call within the hour', rule_id: rule, source_entity: 'leads', record_id: m.refs['lead.new'], status: 'Succeeded', attempts: 1, max_attempts: 3, started_at: m.at(0, '08:10'), finished_at: m.at(0, '08:10') })
    const seq = m.rec('followup_sequences', { name: 'New lead, five days', active: true, steps: 'Day 0: WhatsApp hello\nDay 1: Call\nDay 3: E-mail with rates\nDay 5: Last call' })
    m.rec('sequence_enrolments', { sequence_id: seq.id, lead_id: m.refs['lead.contacted'], lead_name: 'Amina Yusuf', status: 'Running', next_step: 2, next_due: m.at(1) })
    m.rec('message_drafts', { channel: 'WhatsApp', lead_id: m.refs['lead.proposal'], to_name: 'Thomas Meyer', to_phone: '+971501000205', body: 'Dear Thomas, did you have a chance to look at the comparison? I can explain it in ten minutes.', status: 'Pending approval' })
    m.rec('sla_policies', { name: 'New enquiry', activity: 'First call', minutes: 60, priority: 1, pause_waiting: false, escalate_to: users['BW-003']!.id, active: true })
    const dep = Number(q.val(`SELECT id FROM departments WHERE name LIKE 'Operations%'`))
    m.rec('work_items', { title: 'Check the file before it goes to the bank', source_entity: 'mortgage_cases', source_id: m.refs['case.papers'], department_id: dep, activity: 'File check', assignee_id: users['BW-004']!.id, priority: 'High', complexity: 2 })
    m.rec('projects', { name: 'Move to the new office', manager_id: users['BW-000']!.id, status: 'Active', start_date: m.d(-15), end_date: m.d(45), budget: 60_000, description: 'Fit-out, internet, signs, licence address.' })
  })

  await m.step('learning and guides', async () => {
    for (const [seat, course, lesson, score] of [['BW-007', 'core-mortgage', 'ltv-basics', 95], ['BW-007', 'core-mortgage', 'dbr-basics', 90], ['BW-007', 'core-mortgage', 'papers', 85], ['BW-008', 'core-mortgage', 'ltv-basics', 70], ['BW-003', 'core-mortgage', 'ltv-basics', 100]] as const) await m.api(seat, 'POST', '/api/academy/progress', { course_id: course, lesson_id: lesson, quiz_score: score })
    const { ACADEMY_MODULES } = (await import('../../shared/academy')) as unknown as { ACADEMY_MODULES?: { id: string; quiz: { id: string; correctIndex: number }[] }[] }
    const mod = ACADEMY_MODULES?.[0]
    if (mod) {
      await m.api('BW-007', 'POST', '/api/academy/quiz', { moduleId: mod.id, answers: Object.fromEntries(mod.quiz.map(x => [x.id, x.correctIndex])) })
      await m.api('BW-008', 'POST', '/api/academy/quiz', { moduleId: mod.id, answers: Object.fromEntries(mod.quiz.map((x, i) => [x.id, i % 2 ? x.correctIndex : 0])) })
    }
    m.rec('knowledge_articles', { title: 'The first call with a buyer', category: 'SOP', owner_id: users['BW-003']!.id, content: 'Ask for the income, other loans, the price and when they want to move. Never promise a rate. End with the date of the next call.' })
    m.rec('knowledge_articles', { title: 'What each bank wants from the self-employed', category: 'Bank Guidelines', owner_id: users['BW-004']!.id, content: 'Two years of audited accounts, trade licence older than one year, six months of company statements.' })
    const comp = m.rec('competencies', { name: 'Works out what a client can borrow', discipline: 'CBUAE Math & Underwriting', criteria: 'Three examples without a mistake', active: true })
    m.rec('staff_qualifications', { user_id: users['BW-007']!.id, competency_id: comp.id, level: 3, assessed_on: m.d(-60), expires_on: m.d(305), evidence: 'Three files checked by the manager' })
    m.rec('qa_reviews', { user_id: users['BW-008']!.id, reviewer_id: users['BW-003']!.id, channel: 'Inbound / Outbound Call', accuracy_score: 70, etiquette_score: 92, overall_score: 81, findings: 'Friendly, but quoted a rate that has ended.', coaching_plan: 'Open the rate sheet before each call.' })
  })

  await m.step('system', () => {
    const now = nowIso()
    q.run(`INSERT INTO eibor_snapshots(snapshot_id, as_of_date, overnight, one_week, one_month, three_month, six_month, one_year, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, `demo-${day}`, m.d(-1), 3.62, 3.68, 3.74, 3.9, 3.95, 4.02, 'Sample figures', now)
    m.rec('integration_logs', { at: m.at(0, '07:30'), provider: 'Rates', action: 'Daily check', ok: true, summary: 'No change since yesterday' })
    m.rec('webhooks', { name: 'Website', url: 'https://demo-betterway.example/hook', events: 'leads.create', active: false })
    const agent = m.rec('ai_agents', { name: 'Morning helper', title: 'Reads what is late', instructions: 'List the follow-ups that are late and who has to do them.', autonomy: 'Ask first (every action needs approval)', schedule: 'Daily', run_hour: 8, deliver_to: 'In-app only', active: true })
    const run = m.rec('ai_runs', { agent_id: agent.id, started_at: m.at(0, '08:00'), trigger: 'schedule', status: 'ok', output: 'Two follow-ups are late: Noura Al Hashimi and Thomas Meyer, both with Grace Santos.', steps: 2 })
    m.rec('ai_actions', { agent_id: agent.id, run_id: run.id, tool: 'create_task', summary: 'Remind Grace to call Thomas Meyer today', status: 'Pending', created: now })
    m.rec('custom_fields', { entity: 'leads', name: 'pet_name', label: 'Pet friendly building needed', type: 'bool', sort: 1, section: 'Wishes', show_in_list: false })
    q.run(`INSERT INTO ai_conversations(user_id, title, created_at, updated_at) VALUES (?,?,?,?)`, users['BW-007']!.id, 'Loan for a non-resident', now, now)
    const conv = id('ai_conversations')
    q.run(`INSERT INTO ai_messages(conversation_id, user_id, role, content, created_at) VALUES (?,?,?,?,?)`, conv, users['BW-007']!.id, 'user', 'How much can a non-resident borrow for a flat of AED 1.9M?', now)
    q.run(`INSERT INTO ai_messages(conversation_id, user_id, role, content, created_at) VALUES (?,?,?,?,?)`, conv, users['BW-007']!.id, 'assistant', 'Most banks lend up to 60% to a non-resident: about AED 1.14M. (A saved example: in the demo no question leaves this system.)', now)
  })
}
