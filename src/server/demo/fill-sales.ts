// The demo's sales side: leads, calling lists, enquiries, calls, WhatsApp, partners, website, social media.
import { receiveOnlineApplication, receiveWebsiteLead } from '../domain/online-intake'
import { receiveEnquiry } from '../domain/enquiries'
import { createPartnerReferralForAgency, registerPartnerAgency } from '../domain/partner-portal'
import { q, type Row } from '../db'
import { nowIso } from '../util'
import type { Maker } from './fill'

export async function fillSales(m: Maker): Promise<void> {
  const { users } = m
  const advisor = users['BW-007']!.id
  const second = users['BW-008']!.id

  await m.step('leads', async () => {
    const lead = (key: string, days: number, body: Row, more: Row = {}) => {
      const r = m.rec('leads', { marketing_consent: 'Opted in', emirate: 'Dubai', ...body, company: body.company ?? body.contact_name })
      m.old('leads', Number(r.id), days, more)
      m.ref(`lead.${key}`, Number(r.id))
      return Number(r.id)
    }
    const fresh = lead('new', 0, { contact_name: 'Marcus Lindqvist', phone: '+971501000201', email: 'marcus@client.example', status: 'New', source: 'betterwaymortgages.ae', interest: 'Residential Purchase (Ready)', residency: 'expat_resident', employment_type: 'salaried', target_community: 'Dubai Hills Estate', property_value_aed: 3_100_000, est_value: 2_400_000, monthly_income_aed: 62_000, nationality: 'Sweden', notes: 'Asked for a call after 17:00.', owner_id: advisor })
    lead('contacted', 3, { contact_name: 'Amina Yusuf', phone: '+971501000202', email: 'amina@client.example', status: 'Contacted', source: 'Instagram', interest: 'Off-Plan Mortgage', residency: 'expat_resident', employment_type: 'salaried', target_community: 'Dubai Creek Harbour', property_value_aed: 1_750_000, est_value: 875_000, monthly_income_aed: 34_000, nationality: 'Kenya', owner_id: advisor })
    lead('qualified', 6, { contact_name: 'Viktor Petrov', phone: '+971501000203', email: 'viktor@client.example', status: 'Qualified', source: 'Partner Agency Referral', interest: 'Buyout / Refinance', residency: 'expat_resident', employment_type: 'self_employed_full', target_community: 'Arabian Ranches', property_value_aed: 4_600_000, est_value: 2_900_000, monthly_income_aed: 95_000, nationality: 'Bulgaria', salary_bank: 'Mashreq', existing_mortgage_emi_aed: 17_800, aecb_status: 'Clean', owner_id: advisor, notes: 'Pays 6.4% today. The fixed period ended in March.' })
    lead('assessed', 9, { contact_name: 'Noura Al Hashimi', phone: '+971501000204', email: 'noura@client.example', status: 'Eligibility Assessed', source: 'Referral', interest: 'Residential Purchase (Ready)', residency: 'uae_national', employment_type: 'salaried', target_community: 'Al Barari', property_value_aed: 6_200_000, est_value: 4_900_000, monthly_income_aed: 88_000, nationality: 'United Arab Emirates', aecb_status: 'Clean', owner_id: second, referred_by: 'Ahmed Al Suwaidi' })
    lead('proposal', 12, { contact_name: 'Thomas Meyer', phone: '+971501000205', email: 'thomas@client.example', status: 'Proposal Sent', source: 'Google Ads', interest: 'Non-Resident Purchase', residency: 'non_resident', employment_type: 'non_resident_salaried', target_community: 'Palm Jumeirah', property_value_aed: 7_400_000, est_value: 3_700_000, monthly_income_aed: 140_000, nationality: 'Germany', owner_id: second })
    lead('lost', 25, { contact_name: 'Julia Costa', phone: '+971501000206', status: 'Lost', source: 'Meta Ads', interest: 'Residential Purchase (Ready)', residency: 'expat_resident', employment_type: 'salaried', target_community: 'Jumeirah Village Circle', property_value_aed: 980_000, est_value: 780_000, monthly_income_aed: 14_500, nationality: 'Brazil', owner_id: second, notes: 'Bought with a payment plan from the developer.' })
    // Nobody has called these yet: this is how work that waits looks to a manager.
    for (const [i, [name, src, area]] of ([['Farah Hosseini', 'betterwaymortgages.ae', 'Jumeirah Village Circle'], ['Lucas Moreau', 'Website Calculator', 'Business Bay'], ['Ingrid Olsen', 'betterwaymortgages.ae', 'The Springs'], ['Samir Haddad', 'WhatsApp', 'Al Furjan'], ['Wei Zhang', 'betterwaymortgages.ae', 'Dubai Marina'], ['Chloe Martin', 'Meta Ads', 'Town Square Dubai']] as const).entries()) {
      lead(`waiting${i + 1}`, 6 + (i % 3), { contact_name: name, phone: `+97150100021${i}`, status: 'New', source: src, interest: 'Residential Purchase (Ready)', residency: 'expat_resident', employment_type: 'salaried', target_community: area, property_value_aed: 1_400_000 + i * 210_000, est_value: 1_100_000 + i * 160_000, monthly_income_aed: 28_000 + i * 3_000, owner_id: second })
    }
    for (const [i, name] of ['Daria Novikova', 'Oscar Silva', 'Meera Pillai'].entries()) {
      lead(`free${i + 1}`, 1, { contact_name: name, phone: `+97150100022${i}`, status: 'New', source: 'Google Ads', interest: 'Residential Purchase (Ready)', residency: 'expat_resident', employment_type: 'salaried', target_community: 'Dubai South', property_value_aed: 1_600_000, est_value: 1_280_000, monthly_income_aed: 31_000 }, { owner_id: null })
    }
    const follow = async (seat: string, key: string, type: string, outcome: string, next: number | null, notes: string, days: number) => {
      await m.api(seat, 'POST', `/api/v1/follow-ups/${m.refs[`lead.${key}`]}`, { type, outcome, nextDate: next === null ? undefined : m.d(Math.max(0, next)), notes })
      const id = Number(q.val(`SELECT MAX(id) FROM activities`))
      if (next !== null && next < 0) q.run(`UPDATE activities SET followup_date = ? WHERE id = ?`, m.d(next), id)
      if (days) q.run(`UPDATE activities SET created_at = ?, start_at = COALESCE(start_at, ?) WHERE id = ?`, m.at(-days), m.at(-days), id)
    }
    await follow('BW-007', 'contacted', 'Call', 'Callback requested', 0, 'Wants the monthly payment for 50% and 60%. Call back today after lunch.', 2)
    await follow('BW-007', 'qualified', 'WhatsApp', 'Proposal requested', 1, 'Sent the list of papers for a buyout. Will send the liability letter.', 1)
    await follow('BW-008', 'assessed', 'Call', 'Connected', -2, 'Can borrow the full amount. Wants to see three banks.', 5)
    await follow('BW-008', 'proposal', 'E-mail', 'Follow-up needed', -1, 'Sent the comparison for non-residents. No answer yet.', 4)
    await m.api('BW-007', 'POST', `/api/v1/follow-ups/${fresh}`, { type: 'Call', outcome: 'No answer', nextDate: m.d(0), notes: 'Rang twice. Sent a WhatsApp message.' })
  })

  await m.step('possible deals, quotes and agreements', () => {
    const party = m.rec('parties', { name: 'Viktor Petrov', status: 'Prospect', is_customer: true, phone: '+971501000203', email: 'viktor@client.example', advisor_id: advisor, source: 'Partner Agency Referral' })
    m.rec('contacts', { name: 'Viktor Petrov', party_id: party.id, phone: '+971501000203', email: 'viktor@client.example', is_primary: true })
    m.rec('opportunities', { title: 'Buyout from Mashreq, Arabian Ranches villa', party_id: party.id, stage: 'Proposal Sent', value: 2_900_000, probability: 60, expected_close: m.d(35), owner_id: advisor, mode: 'Buyout / Refinance' })
    m.rec('opportunities', { title: 'Second home, Dubai Hills', party_id: party.id, stage: 'Enquiry', value: 1_800_000, probability: 20, expected_close: m.d(120), owner_id: advisor, mode: 'Residential Purchase (Ready)' })
    const bank = m.rec('parties', { name: 'Emirates NBD Mortgage Desk', status: 'Active', is_bank_partner: true, phone: '+971501000301', email: 'mortgages@bank.example', contact_person: 'Relationship manager' })
    m.ref('party.bank', Number(bank.id))
    m.rec('contracts', { title: 'Bank DSA agreement', party_id: bank.id, type: 'Bank DSA Agreement', status: 'Active', start_date: m.d(-300), end_date: m.d(65), auto_renew: false, renewal_notice_days: 60, owner_id: users['BW-001']!.id, terms: 'Commission 1% of the loan, paid 30 days after disbursal.' })
    const code = Number(q.val(`SELECT id FROM charge_codes WHERE code = 'ADV-SME'`))
    const quote = m.rec('quotations', { quote_date: m.d(-4), valid_until: m.d(26), customer_id: party.id, salesperson_id: advisor, mode: 'Refinance Advisory', currency: 'AED', status: 'Sent', terms: 'Payable when the new loan is paid out.', children: { lines: [{ charge_code_id: code, description: 'Refinance advisory', qty: 1, rate: 7500, vat_pct: 5 }] } })
    m.ref('quote', Number(quote.id))
  })

  await m.step('protected client list', async () => {
    const add = async (body: Row) => Number((await m.api('BW-001', 'POST', '/api/crm-vault/leads', body)).id)
    const vip = await add({ client_name: 'Private client A', phone: '+971501000401', email: 'a@private.example', private_details: 'Known to the family. Never call before 11:00.', community_area: 'Emirates Hills', mortgage_purpose: 'Equity Release', loan_band: 'AED 10M to 15M', advisor_brief: 'Owns the villa free of any loan. Wants AED 12M for a second property.' })
    await add({ client_name: 'Private client B', phone: '+971501000402', private_details: 'Met at the exhibition.', community_area: 'Palm Jumeirah', mortgage_purpose: 'Residential Purchase', loan_band: 'AED 5M to 10M' })
    await m.api('BW-001', 'POST', `/api/crm-vault/leads/${vip}/assign`, { user_id: advisor, advisor_brief: 'Call through the app only. You will not see the number.', share_mode: 'masked' })
    m.ref('vault', vip)
    await m.api('BW-001', 'POST', '/api/crm/routing-rules', { name: 'Website leads in turn', active: true, priority: 1, source: 'betterwaymortgages.ae', strategy: 'Round robin', team_roles: 'ADVISOR' })
  })

  await m.step('calling lists', async () => {
    const names = ['Adam Fischer', 'Bianca Rossi', 'Carlos Vega', 'Dina Saleh', 'Erik Hansen', 'Fiona Walsh', 'George Papas', 'Huda Karim', 'Igor Popov', 'Jana Kral', 'Karim Aziz', 'Laura Schmidt', 'Mohit Verma', 'Nina Berg', 'Olivia Grant', 'Paulo Dias', 'Qasim Raza', 'Rita Mendes', 'Stefan Wolf', 'Tara Singh', 'Tariq Farooq', 'Vera Ivanova', 'William Shaw', 'Yara Nassar', 'Zane Cooper', 'Anna Lind', 'Bilal Ahmed', 'Clara Jensen', 'Diego Ruiz', 'Emily Stone']
    const csv = ['Name,Mobile,Area,Budget', ...names.map((n, i) => `${n},05${i % 2 ? '5' : '0'}1002${String(300 + i)},${['Dubai Marina', 'JVC', 'Al Furjan', 'Business Bay'][i % 4]},${1_100_000 + i * 45_000}`), 'No Number,,JVC,900000'].join('\n')
    const bytes = Buffer.from(csv, 'utf8')
    const { upload } = await m.api('BW-000', 'POST', '/api/v1/uploads', { purpose: 'calling-list', target: { name: 'Property seminar, visitors' }, fileName: 'seminar-visitors.csv', mime: 'text/csv', size: bytes.length })
    await m.api('BW-000', 'PUT', `/api/v1/uploads/${upload.id}/chunks/0`, bytes)
    const done = await m.api('BW-000', 'POST', `/api/v1/uploads/${upload.id}/complete`, {})
    const listId = Number(done.listId ?? done.result?.listId ?? q.val(`SELECT MAX(id) FROM calling_lists`))
    m.ref('list', listId)
    for (let i = 0; i < 200 && !['ready', 'failed'].includes(String(q.val(`SELECT status FROM calling_lists WHERE id = ?`, listId))); i++) await new Promise(r => setTimeout(r, 25))
    await m.api('BW-000', 'POST', `/api/v1/calling-lists/${listId}/assign`, { userIds: [advisor, second], count: 24, dncrChecked: true })
    // A list in every state: called, no answer, call back, interested, asked not to be called.
    const mine = q.all<Row>(`SELECT id, full_name FROM cold_calls WHERE list_id = ? AND assigned_to = ? ORDER BY id`, listId, advisor)
    const log = (i: number, status: string, remarks: string, more: Row = {}) => m.api('BW-007', 'POST', `/api/v1/cold-calling/${mine[i]!.id}/log-call`, { status, particular_remarks: remarks, ...more })
    await log(0, 'interested', 'Buys within three months. Wants to know how much can be borrowed.')
    await log(1, 'no_answer', 'Rang out')
    await log(2, 'callback', 'In a meeting', { callback_at: m.at(0, '16:30'), callback_condition: 'After 16:30' })
    await log(3, 'not_interested', 'Just moved, not buying this year')
    await log(4, 'dnc', 'Asked not to be called again')
    await log(5, 'follow_up', 'Send the brochure of rates', { callback_at: m.at(1, '11:00') })
    m.ref('coldcall.interested', Number(mine[0]!.id))
    m.ref('coldcall.callback', Number(mine[2]!.id))
    for (const [i, days] of [[1, 3], [3, 2]] as const) q.run(`UPDATE cold_call_reports SET created_at = ? WHERE cold_call_id = ?`, m.at(-days, '11:30'), mine[i]!.id)
  })

  await m.step('online enquiries', async () => {
    const thread = () => Number(q.val(`SELECT MAX(id) FROM enquiry_threads`))
    const age = (id: number, minutes: number) => {
      const at = new Date(Date.now() - minutes * 60_000).toISOString()
      q.run(`UPDATE enquiry_threads SET created_at = ?, last_message_at = ?, waiting_since = CASE WHEN waiting_since IS NULL THEN NULL ELSE ? END, updated_at = ? WHERE id = ?`, at, at, at, at, id)
      q.run(`UPDATE enquiry_messages SET created_at = ? WHERE thread_id = ? AND direction = 'in'`, at, id)
    }
    receiveWebsiteLead({ eventId: 'demo-1', fullName: 'Hassan Malik', phone: '+971501000501', email: 'hassan@client.example', formId: 'contact', topic: 'First home', goal: 'Buy a ready home', community: 'Al Furjan', propertyPriceAed: 1_900_000, targetLoanAed: 1_520_000, monthlyIncomeAed: 41_000, message: 'We found a townhouse and need to know this week how much we can borrow.', sourcePage: '/contact', marketingConsent: 'Opted in' }, { payload: '{}' })
    m.ref('enquiry.waiting', thread())
    age(thread(), 95)
    receiveEnquiry({ key: 'chat:demo-visitor', source: 'website_chat', subject: 'Chat on the website', name: 'Sophie Laurent', phone: '', email: 'sophie@client.example', page: '/rates', locale: 'en', message: 'Hello, is the 3.99% rate also for non-residents?' })
    const chat = thread()
    await m.api('BW-001', 'POST', `/api/v1/enquiry-desk/${chat}/assign`, { userId: advisor })
    await m.api('BW-007', 'POST', `/api/v1/enquiry-desk/${chat}/note`, { message: 'Non-resident from France. Check which three banks take her employer.' })
    m.ref('enquiry.chat', chat)
    age(chat, 12)
    receiveWebsiteLead({ eventId: 'demo-2', fullName: 'Peter Lang', phone: '+971501000503', email: 'peter@client.example', formId: 'refinance', topic: 'Lower my payment', goal: 'Refinance', community: 'Mudon', targetLoanAed: 2_100_000, message: 'My rate went up to 6.5%. Can you find something better?', sourcePage: '/refinance' }, { payload: '{}' })
    const answered = thread()
    age(answered, 60 * 27)
    await m.api('BW-003', 'POST', `/api/v1/enquiry-desk/${answered}/assign`, { userId: second })
    await m.api('BW-003', 'POST', `/api/v1/enquiry-desk/${answered}/close`, {})
    m.ref('enquiry.closed', answered)
    receiveOnlineApplication(
      {
        applicant: { fullName: 'Leila Mansour', email: 'leila@client.example', phone: '+971501000504', nationality: 'Lebanon', residency: 'expat_resident', employmentType: 'salaried', employerOrCompanyName: 'Gulf Retail Group', monthlyIncomeAed: 38_000, existingEmisAed: 1_900, creditCardLimitsAed: 40_000 },
        property: { emirate: 'Dubai', community: 'Jumeirah Village Circle', projectOrBuilding: 'Garden View', propertyType: 'Apartment', transactionType: 'Resale Purchase (Secondary)', propertyValueAed: 1_350_000, requestedLoanAed: 1_080_000, isFirstHome: true, tenureYears: 25 },
        coApplicants: [{ fullName: 'Karim Mansour', relationshipToMain: 'Spouse', monthlyIncomeAed: 21_000, employmentType: 'salaried', residency: 'expat_resident' }],
        consent: { creditCheck: true, shareWithBanks: true, privacyNotice: true }, sourcePage: '/apply',
      },
      { clientIp: '203.0.113.20', consentedAt: nowIso() },
    )
    m.ref('application.online', Number(q.val(`SELECT MAX(id) FROM case_logins`)))
  })

  await m.step('calls and WhatsApp', async () => {
    const call = (seat: string, days: number, hhmm: string, body: Row) => {
      const at = m.at(days, hhmm)
      if (Date.parse(at) > Date.now()) return
      const sec = Number(body.duration ?? 0)
      q.insert(
        `INSERT INTO pbx_calls(pbx_call_id, direction, event_state, caller_id, destination, user_id, contact_name, lead_id, disposition, duration_sec, started_at, answered_at, ended_at, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        `demo-${seat}-${days}-${hhmm}`, body.in ? 'in' : 'out', 'ended', body.in ? body.phone : '', body.in ? '' : body.phone, users[seat]!.id, body.name, body.lead ?? null, sec ? 'answered' : 'no-answer', sec, at, sec ? at : null, new Date(Date.parse(at) + sec * 1000).toISOString(), body.notes ?? '', at, at,
      )
    }
    call('BW-007', 0, '09:55', { phone: '+971501000202', name: 'Amina Yusuf', lead: m.refs['lead.contacted'], duration: 214, notes: 'Wants the payment for 50% and 60%' })
    call('BW-007', 0, '10:05', { phone: '+971501000201', name: 'Marcus Lindqvist', lead: m.refs['lead.new'], duration: 0 })
    call('BW-007', 0, '10:40', { in: true, phone: '+971501000106', name: 'Elena Rossi', duration: 356, notes: 'Asked about the insurance' })
    call('BW-007', -1, '12:30', { phone: '+971501000203', name: 'Viktor Petrov', lead: m.refs['lead.qualified'], duration: 512 })
    call('BW-007', -1, '15:10', { in: true, phone: '+971501000222', name: 'Unknown caller', duration: 0 })
    call('BW-008', -1, '11:05', { phone: '+971501000205', name: 'Thomas Meyer', lead: m.refs['lead.proposal'], duration: 95 })
    call('BW-003', -1, '10:15', { in: true, phone: '+971501000601', name: 'Palm & Pine Properties', duration: 420, notes: 'New referral' })
    call('BW-004', 0, '10:25', { phone: '+971501000301', name: 'Bank relationship manager', duration: 180, notes: 'Valuation report is out' })
    q.run(`INSERT INTO pbx_extensions(user_id, extension_no, display_name, created_at, updated_at) VALUES (?,?,?,?,?)`, advisor, '107', 'Yousef Karim', nowIso(), nowIso())
    await m.api('BW-007', 'POST', '/api/pbx/sms', { to: '+971501000201', message: 'Hello Marcus, Betterway Mortgages here. I tried to call you. When suits you?' })

    await m.api('BW-007', 'POST', '/api/chat/whatsapp/%2B971501000106', { mode: 'WHATSAPP', body: 'Good morning Elena, the bank approved the loan in principle. The valuer comes on Thursday.', contactName: 'Elena Rossi' })
    await m.api('BW-007', 'POST', '/api/chat/whatsapp/%2B971501000106', { mode: 'INTERNAL_NOTE', body: 'She travels next week. The final offer must be signed before Sunday.', contactName: 'Elena Rossi' })
    await m.api('BW-007', 'POST', '/api/chat/whatsapp/%2B971501000202', { mode: 'WHATSAPP', body: 'Hi Amina, here is the payment for 50%: AED 4,610 a month over 25 years.', contactName: 'Amina Yusuf' })
    for (const [i, [dir, name, wa, body]] of ([['in', 'Elena Rossi', '971501000106', 'Thank you! Do I need to be there for the valuer?'], ['out', 'Elena Rossi', '971501000106', 'No, the seller opens the door. I will send you the report.'], ['in', 'Amina Yusuf', '971501000202', 'Can we also see 60%?']] as const).entries()) {
      m.rec('whatsapp_messages', { at: new Date(Date.now() - (60 - i * 12) * 60_000).toISOString(), direction: dir, wa_id: wa, contact_name: name, body, status: dir === 'in' ? 'received' : 'read', wa_message_id: `demo-wa-${i}`, lead_id: name === 'Amina Yusuf' ? m.refs['lead.contacted'] : null, origin: 'demo' })
    }
    m.rec('communications', { channel: 'WhatsApp Business', customer_phone: '+971501000202', lead_id: m.refs['lead.contacted'], assigned_user_id: advisor, direction: 'Inbound', delivery_status: 'Read', status: 'Open', message_summary: 'Asks for the payment at 60%', sla_due_at: m.at(0, '18:00') })
    m.rec('voice_calls', { started_at: m.at(-1, '20:15'), direction: 'in', from_number: '+971501000222', to_number: '+971500000100', caller_name: 'Meera Pillai', lead_id: m.refs['lead.free3'], language: 'English', outcome: 'Lead captured', status: 'Completed', duration_sec: 132, handoff: false, ended_at: m.at(-1, '20:17'), call_id: 'demo-voice-1', summary: 'Called after hours. Salaried, AED 31,000 a month, wants a two-bedroom in Dubai South.' })
  })

  await m.step('partners', async () => {
    const agency = (key: string, body: Row) => {
      const p = registerPartnerAgency({ password: `Demo-${Math.random().toString(36).slice(2)}A1`, agreement: true, ...body })
      m.ref(`partner.${key}`, Number(p.id))
      return Number(p.id)
    }
    const palm = agency('main', { partnerType: 'agent', contactName: 'Ibrahim Khan', agencyName: 'Palm & Pine Properties', email: 'ibrahim@partner.example', phone: '+971501000601', reraOrn: '10001', tradeLicense: 'TL-10001', corporateBankName: 'Emirates NBD', corporateIban: 'AE070331234567890123456' })
    await m.api('BW-003', 'POST', `/api/v1/partners/${palm}`, { action: 'approve', note: 'Licence checked' })
    m.old('partner_agencies', palm, 140)
    const aff = agency('affiliate', { partnerType: 'affiliate', contactName: 'Mariam Adel', email: 'mariam@partner.example', phone: '+971501000602', introducerSource: 'corporate_hr', affiliateDeclaration: true })
    m.ref('partner.pending', aff)
    const row = q.get<Row>(`SELECT * FROM partner_agencies WHERE id = ?`, palm)!
    for (const [name, phone, price, area, note] of [['Rania Saad', '+971501000611', 2_250_000, 'Dubai Marina', 'Offer accepted, needs a pre-approval fast'], ['Kevin Doyle', '+971501000612', 1_150_000, 'Arjan', 'First home'], ['Sunita Rao', '+971501000613', 3_800_000, 'DAMAC Hills', 'Sells one, buys one']] as const) {
      createPartnerReferralForAgency(row, { clientName: name, clientPhone: phone, propertyPriceAed: price, propertyCommunity: area, note, clientConsent: true })
    }
    const refs = q.all<Row>(`SELECT id FROM partner_referrals ORDER BY id`)
    if (refs[2]) q.run(`UPDATE partner_referrals SET status = 'Payout Eligible', est_payout_aed = ?, agreed_split_pct = 30 WHERE id = ?`, 9_120 * 100, refs[2].id)
    await m.api('BW-000', 'POST', `/api/v1/partners/${palm}/payouts`, { referralId: refs[2]?.id, amountAed: 9120, vatAmountAed: 456, payeeAccountType: 'CORPORATE', destinationIban: 'AE070331234567890123456', ornVerified: true, bankLetterVerified: true, note: 'Paid when both Owners approve' })
    m.rec('partner_announcements', { title: 'Five-year fixed rate drops', category: 'Rate change', bank_name: 'Emirates NBD', body: 'From the first of the month for salaried residents. Send your buyers before the rush.', audience: 'Agents and affiliates', pinned: true, published_on: m.d(-2), status: 'Published' })
    m.rec('partner_resources', { title: 'What a buyer needs for a pre-approval', kind: 'Documents centre', category: 'Client checklist', description: 'One page to send to your client.', url: 'https://demo-betterway.example/checklist', audience: 'Agents and affiliates', sort_order: 1, status: 'Published' })
    m.rec('partner_resources', { title: 'How to send a client in one minute', kind: 'Tutorials', category: 'How-to video', description: 'A short film.', url: 'https://demo-betterway.example/video', duration_min: 2, audience: 'Agents and affiliates', sort_order: 2, status: 'Published' })
  })

  await m.step('website', async () => {
    const offer = (body: Row, seat = 'BW-001') => m.api(seat, 'POST', '/api/website/offers', body)
    await offer({ slug: 'five-year-fixed', title: 'Five years fixed for residents', bank_name: 'Emirates NBD', segment: 'UAE Resident (Salaried)', rate_pct: 3.99, fixed_years: 5, max_ltv_pct: 80, min_salary_aed: 15_000, published: true, sort_order: 1, status: 'Published', highlights: 'No processing fee this month' })
    await offer({ slug: 'three-year-fixed', title: 'Three years fixed', bank_name: 'ADCB', segment: 'UAE Resident (Salaried)', rate_pct: 3.85, fixed_years: 3, max_ltv_pct: 80, min_salary_aed: 12_000, published: true, sort_order: 2, status: 'Published' })
    await offer({ slug: 'non-resident', title: 'Buy from abroad', bank_name: 'Mashreq Bank', segment: 'Non-Resident', rate_pct: 4.75, fixed_years: 3, max_ltv_pct: 60, min_salary_aed: 25_000, sort_order: 3, highlights: 'Waiting for the Owners' }, 'BW-006')
    await m.api('BW-006', 'POST', '/api/website/banners', { code: 'winter', title: 'Pre-approval in five days', subtitle: 'Free, and without a visit to the bank', cta_label: 'Start', cta_href: 'https://demo-betterway.example/apply', placement: 'Hero', active: true, sort_order: 1 })
    m.rec('campaigns', { name: 'First-home buyers, winter', type: 'Google Ads', status: 'Running', start_date: m.d(-20), end_date: m.d(25), budget: 18_000, actual_cost: 9_400, owner_id: users['BW-006']!.id, description: 'Search ads for buyers in JVC, Al Furjan and Town Square.' })
    m.rec('campaigns', { name: 'Open day at the sales centre', type: 'Referral', status: 'Planned', start_date: m.d(12), end_date: m.d(12), budget: 6_000, owner_id: users['BW-006']!.id })
    m.rec('case_study_scenarios', { code: 'CS-01', category: 'Buyout', title: 'Lower payment after the fixed period', client_profile: 'Salaried couple, villa in Arabian Ranches', challenge: 'The rate rose to 6.4% when the fixed period ended.', strategy_applied: 'Moved the loan to a bank with a new fixed rate, settlement fee compared first.', winning_outcome: 'AED 3,900 less every month.', tags: 'buyout, villa', is_active: true })
  })

  await m.step('social media', async () => {
    const c = await m.api('BW-006', 'POST', '/api/v1/social-media/campaigns', { title: 'Pre-approval in five days', caption: 'Know what you can borrow before you view a home. Message us for the list of papers.', hashtags: '#dubaimortgage #firsthome', platforms: ['instagram', 'linkedin', 'facebook'], due_date: m.d(1), priority: 'high' })
    const id = Number(c.campaign?.id ?? c.id ?? q.val(`SELECT MAX(id) FROM social_campaigns`))
    m.ref('social.campaign', id)
    await m.api('BW-007', 'POST', `/api/v1/social-media/campaigns/${id}/mark-posted`, { platform: 'instagram', status: 'posted', notes: 'Posted as a story too' })
    await m.api('BW-003', 'POST', `/api/v1/social-media/campaigns/${id}/mark-posted`, { platform: 'linkedin', status: 'posted' })
    await m.api('BW-006', 'POST', '/api/v1/social-media/campaigns', { title: 'Meet the team: Fatima', caption: 'She takes your file to the bank.', hashtags: '#team', platforms: ['instagram'], due_date: m.d(6), priority: 'normal' })
    const s = await m.api('BW-008', 'POST', '/api/v1/social-media/submissions', { title: 'Keys day in Al Furjan', content_type: 'video', target_platforms: ['instagram'], caption_idea: 'Ten seconds of a client getting the keys' })
    m.ref('social.submission', Number(s.submission?.id ?? s.id ?? q.val(`SELECT MAX(id) FROM social_submissions`)))
    const s2 = await m.api('BW-007', 'POST', '/api/v1/social-media/submissions', { title: 'Three questions before you sign', content_type: 'video', target_platforms: ['linkedin'], caption_idea: 'Short talk in the office' })
    await m.api('BW-006', 'PATCH', `/api/v1/social-media/submissions/${Number(s2.submission?.id ?? s2.id ?? q.val(`SELECT MAX(id) FROM social_submissions`))}/review`, { status: 'approved', reviewer_notes: 'Good idea. Film it on Monday.' })
  })
}
