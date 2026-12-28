// The demo's staff: files, attendance, leave, visas, warnings, daily work and plans, tasks, follow-up, reports, letters.
import { nowIso } from '../util'
import { q, type Row } from '../db'
import type { Maker } from './fill'
import { DEMO_PEOPLE } from './people'
import { demoFace } from './portrait'

const PAY: Record<string, { basic: number; housing: number; transport: number; joined: number; nationality: string; model: string; visa: number }> = {
  'BW-000': { basic: 6500, housing: 2500, transport: 800, joined: 620, nationality: 'India', model: 'Salaried Management / Operations', visa: 210 },
  'BW-003': { basic: 11000, housing: 4500, transport: 1200, joined: 900, nationality: 'United Kingdom', model: 'Salaried + Commission', visa: 160 },
  'BW-004': { basic: 10500, housing: 4200, transport: 1000, joined: 780, nationality: 'Pakistan', model: 'Salaried Management / Operations', visa: 41 },
  'BW-005': { basic: 9000, housing: 3800, transport: 1000, joined: 700, nationality: 'Bulgaria', model: 'Salaried Management / Operations', visa: 305 },
  'BW-006': { basic: 9500, housing: 3800, transport: 1000, joined: 480, nationality: 'Japan', model: 'Salaried Management / Operations', visa: 250 },
  'BW-007': { basic: 5000, housing: 2500, transport: 1000, joined: 540, nationality: 'Jordan', model: 'Salaried + Commission', visa: 120 },
  'BW-008': { basic: 5000, housing: 2500, transport: 1000, joined: 95, nationality: 'Philippines', model: 'Salaried + Commission', visa: 18 },
}
export const STAFF = Object.keys(PAY)

/** Everybody has a photo, except the person of the scenario where one is added. */
const WITHOUT_PHOTO = 'BW-007'

export async function fillPeople(m: Maker): Promise<void> {
  const { users, day } = m

  await m.step('photos and own designs', async () => {
    for (const { empCode } of DEMO_PEOPLE) {
      if (empCode === WITHOUT_PHOTO) continue
      const form = Buffer.concat([Buffer.from('--demo\r\nContent-Disposition: form-data; name="file"; filename="me.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'), await demoFace(empCode), Buffer.from('\r\n--demo--\r\n')])
      await m.api(empCode, 'POST', '/api/v1/staff-photo/me', form, { 'content-type': 'multipart/form-data; boundary=demo' })
    }
    const own = (seat: string, design: string, edits: Row) => m.api(seat, 'PUT', `/api/v1/brand-kit/${users[seat]!.name.toLowerCase().replace(/\s+/g, '-')}/designs/${design}`, { edits })
    await own('BW-008', 'post', { headline: 'First home in Dubai? Start with three questions.', subline: 'Your salary, your savings and the area you like. I tell you what fits.', show: { photo: true } })
    await own('BW-008', 'card-front', { line: 'I speak English and Filipino' })
    await own('BW-008', 'signature', { line: 'I speak English and Filipino', show: { photo: true } })
  })

  await m.step('staff files', () => {
    let n = 0
    for (const seat of STAFF) {
      const p = PAY[seat]!
      n += 1
      q.run(
        `UPDATE employees SET join_date = ?, nationality = ?, dob = ?, passport_no = ?, passport_expiry = ?, emirates_id = ?, eid_expiry = ?, visa_no = ?, visa_expiry = ?, labour_card_no = ?,
           health_card_expiry = ?, work_permit_no = ?, work_permit_expiry = ?, iloe_status = ?, compensation_model = ?, basic_salary = ?, housing_allowance = ?, transport_allowance = ?, bank_iban = ?, bank_name = ?,
           bank_routing_code = ?, mol_person_id = ?, status = ? WHERE id = ?`,
        m.d(-p.joined), p.nationality, `19${84 + n}-0${n}-1${n}`, `X00${4410 + n}7`, m.d(700 + n * 40), `784-19${84 + n}-10000${n}0-${n}`, m.d(p.visa), `201/2024/2/10000${n}`, m.d(p.visa), `9000${n}112`,
        m.d(p.visa - 8), `WP-55010${n}`, m.d(p.visa), seat === 'BW-008' ? 'Not subscribed' : 'Subscribed', p.model, p.basic * 100, p.housing * 100, p.transport * 100, `AE0702600010000000000${n}1`.slice(0, 23), 'Emirates NBD',
        '302620122', `0000000000000${n}`, seat === 'BW-008' ? 'Probation' : 'Active', users[seat]!.emp,
      )
    }
    // Who reports to whom, so "My team" and the organisation chart have something to show.
    const boss = (seat: string, to: string) => q.run(`UPDATE employees SET manager_id = ? WHERE id = ?`, users[to]!.emp, users[seat]!.emp)
    boss('BW-007', 'BW-003')
    boss('BW-008', 'BW-003')
    for (const s of ['BW-000', 'BW-003', 'BW-004', 'BW-005', 'BW-006']) boss(s, 'BW-001')
    m.ref('person.grace', users['BW-008']!.id)
    m.ref('person.yousef', users['BW-007']!.id)
    m.ref('employee.grace', users['BW-008']!.emp)
  })

  await m.step('organisation chart', () => {
    const dep = (name: string) => Number(q.val(`SELECT id FROM departments WHERE name LIKE ?`, `${name}%`)) || null
    const add = (code: string, title: string, department: string, seat: string, up?: number, team = '') =>
      Number(m.rec('positions', { code, title, department_id: dep(department), holder_user_id: users[seat]!.id, reports_to_id: up ?? null, team_name: team, active: true }).id)
    const mp = add('OWN-1', 'Co-Owner, Managing Partner', 'Executive', 'BW-001')
    add('OWN-2', 'Co-Owner, Founder', 'Executive', 'BW-002')
    const tm = add('SAL-1', 'Sales Team Manager', 'Mortgage', 'BW-003', mp, 'Sales team')
    add('SAL-2', 'Mortgage Advisor', 'Mortgage', 'BW-007', tm, 'Sales team')
    add('SAL-3', 'Mortgage Advisor', 'Mortgage', 'BW-008', tm, 'Sales team')
    add('OPS-1', 'Operations Manager', 'Operations', 'BW-004', mp)
    add('HR-1', 'HR & Licensing Manager', 'Human', 'BW-005', mp)
    add('MKT-1', 'Marketing & IT Lead', 'IT', 'BW-006', mp)
    add('ADM-1', 'Office Administrator', 'Administration', 'BW-000', mp)
  })

  await m.step('teams', async () => {
    await m.api('BW-001', 'POST', '/api/v1/teams', { name: 'Handover campaign', leaderId: users['BW-003']!.id, memberIds: [users['BW-006']!.id, users['BW-008']!.id] })
  })

  // Two months of attendance: mostly normal days, with a late one, a half day, a visit, remote work and one absence.
  await m.step('attendance', () => {
    const now = nowIso()
    const from = `${m.d(-31).slice(0, 7)}-01`
    const insert = (seat: string, date: string, status: string, inAt: string, outAt: string, mode = 'Office Reception QR', note = '') => {
      const at = (hhmm: string) => (hhmm ? new Date(`${date}T${hhmm}:00+04:00`).toISOString() : null)
      const cin = at(inAt)
      const cout = at(outAt)
      const hours = cin && cout ? Math.round((Date.parse(cout) - Date.parse(cin)) / 36_000) / 100 : null
      const id = q.insert(
        `INSERT INTO attendance(employee_id, att_date, check_in, check_out, hours, status, checkin_mode, daily_report_verified, note, version, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
        users[seat]!.emp, date, cin, cout, hours, status, cin ? mode : null, cout ? 1 : 0, note, cin ?? now, cout ?? cin ?? now,
      )
      if (cin) {
        const late = status === 'Late' ? Math.max(0, Number(inAt.slice(0, 2)) * 60 + Number(inAt.slice(3)) - 570) : 0
        q.insert(
          `INSERT INTO attendance_events(event_no, employee_id, user_id, work_date, shift_name, grace_minutes, terminal_type, check_in_at, check_out_at, duty_status, late_minutes, overtime_minutes, notes, version, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,
          `ATT-${date.replace(/-/g, '')}-${users[seat]!.emp}`, users[seat]!.emp, users[seat]!.id, date, 'Mon–Fri 09:30–18:30 · Sat 10:00–16:00', 10, mode === 'Field Visit Live GPS' ? 'Live GPS Field Check-In' : 'Office Reception QR',
          cin, cout, late ? 'Late Arrival' : 'On Duty', late, 0, note, cin, cout ?? cin,
        )
      }
      return id
    }
    const early = (h: string, i: number) => `${h}:${String(10 + ((i * 7) % 18)).padStart(2, '0')}`
    let i = 0
    for (let back = 70; back >= 1; back--) {
      const date = m.d(-back)
      const wd = new Date(`${date}T12:00:00Z`).getUTCDay()
      if (date < from || wd === 0) continue
      const sat = wd === 6
      for (const seat of STAFF) {
        i += 1
        if (seat === 'BW-006' && back >= 9 && back <= 13) insert(seat, date, 'On leave', '', '', undefined, 'Annual leave')
        else if (seat === 'BW-000' && back === 22) insert(seat, date, 'On leave', '', '', undefined, 'Sick leave')
        else if (seat === 'BW-008' && [3, 8, 15, 16].includes(back)) insert(seat, date, 'Late', '10:14', sat ? '16:00' : '18:35', undefined, 'Traffic')
        else if (seat === 'BW-008' && back === 19) insert(seat, date, 'Absent', '', '', undefined, 'No message received')
        else if (seat === 'BW-007' && back % 9 === 4) insert(seat, date, 'Field Bank Visit', '09:25', '17:50', 'Field Visit Live GPS', 'Bank and client visits')
        else if (seat === 'BW-003' && back === 12) insert(seat, date, 'Half day', '09:20', '13:30', undefined, 'Personal appointment, agreed')
        else if (seat === 'BW-006' && back === 5) insert(seat, date, 'Remote', '09:28', '18:30', 'Manager Override', 'Website release from home')
        else insert(seat, date, 'Present', sat ? early('09', i + 4) : early('09', i), sat ? `16:0${i % 9}` : `18:${30 + (i % 25)}`)
      }
    }
    // Today everyone is in except one advisor, who has not checked in yet, and one who waits for an approval.
    if (new Date(`${day}T12:00:00Z`).getUTCDay() !== 0) {
      const nowDubai = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(11, 16)
      for (const [n, seat] of STAFF.filter(s => s !== 'BW-008' && s !== 'BW-006').entries()) {
        const planned = early('09', n * 3 + 1)
        insert(seat, day, 'Present', planned < nowDubai ? planned : nowDubai, '')
      }
    }
  })

  await m.step('a check-in that waits', async () => {
    const { dubaiTimeStr } = await m.phone('BW-006', '/api/v1/attendance/checkin', { action: 'field_checkin', reason: 'Working from home', place: 'Al Furjan, building 12' }, { lat: 25.02914, lng: 55.14862 }, true)
    // The demo is built at any hour; this check-in belongs to the morning.
    const at = new Date(Math.min(Date.now(), Date.parse(m.at(0, '09:12'))))
    const id = Number(q.val(`SELECT MAX(id) FROM attendance_events WHERE user_id = ?`, users['BW-006']!.id))
    q.run(`UPDATE attendance_events SET check_in_at = ?, created_at = ?, late_minutes = 0, duty_status = 'On Duty' WHERE id = ?`, at.toISOString(), at.toISOString(), id)
    const hhmm = new Date(at.getTime() + 4 * 3_600_000).toISOString().slice(11, 16)
    q.run(`UPDATE notifications SET body = replace(body, ?, ?) WHERE link = '/check-ins'`, String(dubaiTimeStr).slice(0, 5), hhmm)
  })

  await m.step('leave', async () => {
    const ask = async (seat: string, body: Row, by = seat) => Number((await m.api(by, 'POST', '/api/hr-desk/leave', by === seat ? body : { ...body, employeeId: users[seat]!.emp })).leave?.id ?? q.val(`SELECT MAX(id) FROM leave_requests`))
    const taken = await ask('BW-006', { type: 'Annual', from: m.d(-13), to: m.d(-9), reason: 'Family visit' }, 'BW-005')
    if (q.val(`SELECT status FROM leave_requests WHERE id = ?`, taken) === 'Pending') await m.api('BW-001', 'POST', `/api/hr-desk/leave/${taken}/decide`, { decision: 'Approved', note: 'Enjoy. Handover with Priya is done.' })
    m.old('leave_requests', taken, 30, { decided_at: m.at(-29) })
    const open = await ask('BW-008', { type: 'Annual', from: m.d(18), to: m.d(24), reason: 'Travel home for a family wedding' })
    m.ref('leave.pending', open)
    await ask('BW-007', { type: 'Sick', from: m.d(1), to: m.d(1), reason: 'Dentist appointment' })
    const no = await ask('BW-003', { type: 'Annual', from: m.d(2), to: m.d(9), reason: 'Short holiday' })
    await m.api('BW-001', 'POST', `/api/hr-desk/leave/${no}/decide`, { decision: 'Rejected', note: 'Two transfers that week. Please choose the week after.' })
    m.old('leave_requests', no, 6)
  })

  await m.step('visas and staff licences', () => {
    const visa = (seat: string, body: Row) => m.rec('immigration_cases', { employee_id: users[seat]!.emp, pro_user_id: users['BW-005']!.id, sponsorship_type: 'Company Sponsored', ...body })
    m.ref('visa.grace', Number(visa('BW-008', { case_type: 'New Employment Visa', status: 'Medical Scheduled', application_ref: 'MB-2210458', submitted_date: m.d(-12), permit_expiry_date: m.d(18), government_fee: 3750, notes: 'Medical on the 2nd floor of the centre. Passport needed.' }).id))
    visa('BW-004', { case_type: 'Visa & Permit Renewal', status: 'Checklist Verification', permit_expiry_date: m.d(41), government_fee: 4200, notes: 'Photo and insurance still missing' })
    visa('BW-003', { case_type: 'Visa & Permit Renewal', status: 'Completed', application_ref: 'MB-2198001', submitted_date: m.d(-220), permit_expiry_date: m.d(160), government_fee: 4100 })
    for (const [seat, status, days] of [['BW-007', 'Authorised', 240], ['BW-003', 'Authorised', 26], ['BW-008', 'Pending HR Verification', 365]] as const) {
      m.rec('agent_authorisations', { employee_id: users[seat]!.emp, user_id: users[seat]!.id, license_card_no: `BRK-7${users[seat]!.emp}114`, card_expiry_date: m.d(days), registration_status: seat === 'BW-008' ? 'Pending' : 'Active', cbuae_exam_passed: seat !== 'BW-008', work_auth_verified: true, aml_training_completed: seat !== 'BW-008', conduct_policy_acknowledged: true, status })
    }
    m.rec('hr_lifecycle_cases', { case_type: 'Candidate Offer & Onboarding', candidate_or_subject_name: 'Lina Aziz', effective_date: m.d(14), notes: 'Mortgage advisor. Offer accepted, visa papers awaited.' })
    m.rec('hr_lifecycle_cases', { case_type: 'Probation Review', employee_id: users['BW-008']!.emp, user_id: users['BW-008']!.id, candidate_or_subject_name: 'Grace Santos', effective_date: m.d(85), notes: 'Six months are over in three months: review sales and attendance.' })
  })

  await m.step('warnings', async () => {
    const w = await m.api('BW-005', 'POST', '/api/warnings', {
      employee_id: users['BW-008']!.emp, employee_name: 'Grace Santos', level: 'Verbal warning (recorded)', category: 'Attendance & punctuality', incident_date: m.d(-15), issue_date: m.d(-14), subject: 'Late three times in two weeks',
      description: 'Late on three working days without a message to the manager.', expected_improvement: 'At the office by 09:30, or a message before 09:00.', review_date: m.d(16),
    })
    m.ref('warning', Number(w.warning?.id ?? w.id ?? q.val(`SELECT MAX(id) FROM employee_warnings`)))
  })

  // Past days as they really are kept: what was planned, what was done, and why something was not.
  await m.step('daily work and plans', async () => {
    const work = (seat: string, date: string, kind: string, title: string, more: Row = {}, hhmm = '11:00') => {
      const at = new Date(`${date}T${hhmm}:00+04:00`).toISOString()
      return q.insert(
        `INSERT INTO daily_work_entries(user_id, user_name, work_date, kind, title, contact_name, contact_phone, company, case_ref, outcome, notes, source, created_at, updated_at, qty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        users[seat]!.id, users[seat]!.name, date, kind, title, more.name ?? '', more.phone ?? '', more.company ?? '', more.ref ?? '', more.outcome ?? '', more.notes ?? '', 'manual', at, at, more.qty ?? 1,
      )
    }
    const plan = (seat: string, date: string, kind: string, title: string, status: string, more: Row = {}) => {
      const at = new Date(`${m.d(-1) < date ? m.d(-1) : date}T08:00:00+04:00`).toISOString()
      return q.insert(
        `INSERT INTO daily_plan_items(user_id, user_name, plan_date, kind, title, contact_name, contact_phone, company, case_ref, notes, status, done_at, miss_reason, created_at, updated_at, qty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        users[seat]!.id, users[seat]!.name, date, kind, title, more.name ?? '', more.phone ?? '', more.company ?? '', more.ref ?? '', '', status, status === 'Done' ? at : null, more.reason ?? '', at, at, more.qty ?? 0,
      )
    }
    for (let back = 1; back <= 12; back++) {
      const d = m.workday(back)
      work('BW-007', d, 'CALL', 'Calls to new leads', { qty: 14 + (back % 5), outcome: `${3 + (back % 3)} want a call back` }, '10:15')
      work('BW-007', d, 'FOLLOW_UP', back % 2 ? 'Followed up on missing papers' : 'Followed up on the offer sent', { name: back % 2 ? 'Rahul Sharma' : 'Elena Rossi', outcome: 'Will send tonight' }, '12:10')
      if (back % 3 === 1) work('BW-007', d, 'VISIT', 'Met a client at the sales centre', { name: 'David Okafor', company: 'Dubai Creek Harbour', outcome: 'Wants to go ahead' }, '15:30')
      if (back % 4 === 2) work('BW-007', d, 'B2B', 'Coffee with a partner agency', { company: 'Palm & Pine Properties', outcome: 'Two buyers coming this week' }, '16:40')
      if (back % 2) work('BW-008', d, 'CALL', 'Calling list, morning round', { qty: 9, outcome: '1 interested' }, '11:20')
      if (back % 5 === 0) work('BW-008', d, 'DOCS', 'Collected salary certificate', { name: 'Hannah Weber' }, '13:00')
      work('BW-003', d, 'MEETING', 'Morning meeting with the sales team', { outcome: 'Plans checked, numbers given out' }, '09:50')
      work('BW-003', d, 'FOLLOW_UP', 'Checked open cases with the advisors', { qty: 4 }, '16:00')
      work('BW-004', d, 'BANK', back % 2 ? 'Followed up at the bank about a valuation' : 'Sent a complete file to the bank', { company: back % 2 ? 'Emirates NBD' : 'ADCB', outcome: 'Answer expected tomorrow' }, '11:40')
      work('BW-004', d, 'DOCS', 'Checked papers uploaded by clients', { qty: 5 }, '14:20')
      work('BW-005', d, 'OTHER', back % 2 ? 'Attendance and leave checked' : 'Visa papers prepared', {}, '10:30')
      work('BW-000', d, 'OTHER', 'Reception, post and calls answered', { qty: 11 }, '12:00')
      work('BW-006', d, 'ENQUIRY', 'Website enquiries passed on', { qty: 3 }, '10:40')
      plan('BW-007', d, 'CALL', 'Call the leads from yesterday', 'Done', {})
      plan('BW-007', d, 'FOLLOW_UP', back % 2 ? 'Ask for the missing papers' : 'Explain the bank offer', 'Done', { name: back % 2 ? 'Rahul Sharma' : 'Elena Rossi' })
      if (back % 3 === 0) plan('BW-007', d, 'VISIT', 'Visit the trustee office', 'Planned', { reason: 'Appointment moved by the bank' })
      plan('BW-008', d, 'CALL', 'Call 20 numbers from my list', back % 2 ? 'Planned' : 'Done', { reason: back === 1 ? '' : back % 2 ? 'Client meeting took longer' : '' })
      plan('BW-004', d, 'BANK', 'Ask the bank about open files', 'Done', {})
    }
    // Today: some of it done, the rest still to do.
    const nowDubai = new Date(Date.now() + 4 * 3_600_000).toISOString().slice(11, 16)
    const by = (hhmm: string) => (hhmm < nowDubai ? hhmm : nowDubai)
    work('BW-007', day, 'CALL', 'Calls to new leads', { qty: 6, outcome: '2 want a call back' }, by('10:20'))
    work('BW-007', day, 'DOCS', 'Received the signed Form F', { name: 'Elena Rossi' }, by('11:05'))
    work('BW-003', day, 'MEETING', 'Morning meeting with the sales team', { outcome: 'Leads given out' }, by('09:50'))
    work('BW-004', day, 'BANK', 'Valuation report received', { company: 'Emirates NBD' }, by('10:45'))
    plan('BW-007', day, 'FOLLOW_UP', 'Call back about the offer', 'Planned', { name: 'Elena Rossi', phone: '+971501000106' })
    plan('BW-007', day, 'MEETING', 'Show the bank comparison', 'Planned', { name: 'Maria Fernandez', phone: '+971501000103' })
    plan('BW-007', day, 'CALL', 'Call the leads from yesterday', 'Done', {})
    plan('BW-007', day, 'CALL', 'Calls', 'Planned', { qty: 20 })
    plan('BW-008', day, 'CALL', 'Call 20 numbers from my list', 'Planned', {})
    plan('BW-004', day, 'BANK', 'Send the final offer for signature', 'Planned', { name: 'Sara Ibrahim', company: 'ADCB' })
    plan('BW-003', day, 'OTHER', 'Write the weekly report for the Owners', 'Planned', {})
    for (const [seat, kind, title, name] of [['BW-007', 'VISIT', 'Meet at the property', 'Chen Wei'], ['BW-007', 'CALL', 'Call three numbers from the seminar', ''], ['BW-003', 'MEETING', 'Plan next month with Grace', 'Grace Santos'], ['BW-004', 'BANK', 'Collect the cheques for the transfer', 'Nadia Khoury']] as const) {
      await m.api(seat, 'POST', '/api/v1/day-plan', { date: new Date(`${m.d(1)}T12:00:00Z`).getUTCDay() === 0 ? m.d(2) : m.d(1), kind, title, contactName: name })
    }
    // Reports handed in at the end of the day.
    for (const [seat, back, status] of [['BW-007', 1, 'Submitted (Frozen)'], ['BW-007', 2, 'Approved by Manager'], ['BW-008', 1, 'Overdue'], ['BW-008', 2, 'Returned for Clarification'], ['BW-004', 1, 'Submitted (Frozen)'], ['BW-005', 1, 'Approved by Manager'], ['BW-003', 1, 'Submitted (Frozen)']] as const) {
      const r = m.rec('daily_reports', {
        employee_id: users[seat]!.emp, user_id: users[seat]!.id, manager_id: users[seat === 'BW-007' || seat === 'BW-008' ? 'BW-003' : 'BW-001']!.id, report_date: m.workday(back), status,
        outcomes_narrative: 'Called the new leads, moved two files forward and met one partner.', blockers_narrative: seat === 'BW-008' ? 'Some numbers were busy all day.' : '', next_day_priorities: 'Finish the open follow-ups first.',
      })
      m.old('daily_reports', Number(r.id), back, { status, ...(status === 'Overdue' ? {} : { submitted_at: m.at(-back, '18:20') }), ...(status === 'Returned for Clarification' ? { manager_feedback: 'How many of the 20 numbers did you reach?' } : {}) })
    }
  })

  await m.step('tasks', async () => {
    const give = async (from: string, to: string, title: string, due: number, priority = 'Normal', status = 'Todo', description = '') => {
      const { task } = await m.api(from, 'POST', '/api/v1/tasks', { title, description, priority, dueDate: m.d(due), assignedTo: users[to]!.id })
      if (status !== 'Todo') await m.api(to, 'PATCH', `/api/v1/tasks/${task.id}`, { status })
      return Number(task.id)
    }
    m.ref('task.today', await give('BW-003', 'BW-007', 'Send the bank comparison to the Fernandez family', 0, 'High', 'Todo', 'Three banks, five-year fixed. They decide this week.'))
    m.ref('task.late', await give('BW-003', 'BW-008', 'Call the six website leads from last week', -4, 'Urgent'))
    await give('BW-003', 'BW-008', 'Ask Hannah Weber for her passport copy', 1, 'Normal', 'In progress')
    await give('BW-003', 'BW-007', 'Prepare the price list for the seminar', -1, 'Normal', 'Done')
    await give('BW-001', 'BW-004', 'Check the cheques for the Palm Jumeirah transfer', 1, 'High')
    await give('BW-001', 'BW-003', 'Send the sales plan for next month', 3, 'High', 'In progress')
    await give('BW-001', 'BW-005', 'Renew the trade licence', 20, 'High')
    await give('BW-004', 'BW-007', 'Get the last three bank statements', 0, 'High', 'Todo', 'The bank will not start without them.')
    await give('BW-005', 'BW-008', 'Go to the visa medical', 2)
    await give('BW-000', 'BW-006', 'New photo for the reception screen', 5, 'Low')
    const f = await give('BW-007', 'BW-007', 'Follow up on the Al Furjan valuation', 0)
    await m.api('BW-007', 'POST', `/api/home/tasks/${f}/followups`, { note: 'Spoke with the valuer. The report comes tomorrow morning.', channel: 'Call', next_followup_date: m.d(1) })
    q.run(`UPDATE tasks SET created_at = ? WHERE due_date < ?`, m.at(-8), day)
  })

  await m.step('questions to staff', async () => {
    const ask = async (from: string, to: string, about: string, subject: string, question: string, due: number) =>
      Number((await m.api(from, 'POST', '/api/v1/staff-questions', { userId: users[to]!.id, about, subject, question, due: m.d(due) })).question.id)
    const open = await ask('BW-003', 'BW-008', 'Lead', 'Six website leads', 'These came in last week and nobody has called yet. What is happening with them?', 0)
    q.run(`UPDATE staff_questions SET due_date = ?, created_at = ? WHERE id = ?`, m.d(-1), m.at(-2), open)
    m.ref('question.open', open)
    const answered = await ask('BW-005', 'BW-007', 'Attendance', 'Check-out missing', 'You did not check out on Tuesday. When did you leave?', 1)
    await m.api('BW-007', 'POST', `/api/v1/staff-questions/${answered}/messages`, { body: 'I was with a client at the trustee office until 18:30 and forgot to check out.' })
    m.ref('question.answered', answered)
    const closed = await ask('BW-001', 'BW-004', 'Mortgage case', 'Final offer at ADCB', 'Is the final offer for the Al Furjan townhouse ready?', 1)
    await m.api('BW-004', 'POST', `/api/v1/staff-questions/${closed}/messages`, { body: 'Yes, it came this morning. The client signs tomorrow.' })
    await m.api('BW-001', 'POST', `/api/v1/staff-questions/${closed}/close`)
  })

  await m.step('reports to the Owners', async () => {
    const send = async (who: string, concern: string, details: string) =>
      Number((await m.api('BW-003', 'POST', '/api/v1/staff-reports', { userId: users[who]!.id, from: m.d(-21), to: m.d(-1), concern, details })).report.id)
    const open = await send('BW-008', 'Follow-ups not done', 'Six website leads waited a week without a call, although we spoke about it twice.')
    m.ref('staffreport.open', open)
    await m.api('BW-008', 'POST', `/api/v1/staff-reports/${open}/notes`, { body: 'I was new to the lead list and thought they were given to Yousef. I have called two of them now.' }).catch(() => m.api('BW-003', 'POST', `/api/v1/staff-reports/${open}/notes`, { body: 'Grace says she thought they were given to Yousef.' }))
    const good = await send('BW-007', 'Good work', 'Every follow-up was done on the day, and two clients wrote to thank Yousef.')
    m.ref('staffreport.good', good)
  })

  await m.step('letters and salary papers', async () => {
    const p = PAY['BW-007']!
    const c = await m.api('BW-005', 'POST', '/api/hr-desk/documents', {
      kind: 'Salary certificate', employeeId: users['BW-007']!.emp, designation: 'Senior Mortgage Advisor', joinDate: m.d(-p.joined), nationality: p.nationality, passportNo: 'X0044167', emiratesId: '784-1990-1000060-6',
      basicAed: p.basic, housingAed: p.housing, transportAed: p.transport, otherAed: 0, bankName: 'Emirates NBD', iban: 'AE070260001000000000061', addressedTo: 'Emirates NBD', purpose: 'Car loan', saveToFile: false,
    })
    m.ref('hrdoc.certificate', Number(c.document?.id ?? c.id ?? q.val(`SELECT MAX(id) FROM hr_documents`)))
  })

  await m.step('devices and sign-ins', () => {
    const at = nowIso()
    for (const [seat, model, os, status] of [['BW-007', 'Galaxy S24', 'Android 16', 'Trusted'], ['BW-003', 'Pixel 9', 'Android 16', 'Trusted'], ['BW-008', 'Redmi Note 13', 'Android 15', 'Trusted'], ['BW-004', 'iPhone 16', 'iOS 20', 'Trusted']] as const) {
      q.run(
        `INSERT INTO mobile_devices(user_id, employee_id, device_id, device_name, platform, model, manufacturer, os_version, app_version, status, last_seen_at, registered_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        users[seat]!.id, users[seat]!.emp, `demo-${seat}`, `${users[seat]!.name.split(' ')[0]}'s ${model}`, os.split(' ')[0]!.toLowerCase(), model, model.split(' ')[0], os, '4.16.0', status, at, m.at(-60),
      )
    }
    for (const [seat, ok, days] of [['BW-007', 1, 0], ['BW-003', 1, 0], ['BW-008', 0, 0], ['BW-008', 1, 0], ['BW-005', 1, -1]] as const) {
      q.run(`INSERT INTO login_events(at, email, user_id, success, reason, ip, user_agent) VALUES (?,?,?,?,?,?,?)`, m.at(days, '08:58'), users[seat]!.email, users[seat]!.id, ok, ok ? 'password' : 'Wrong password', '203.0.113.10', 'Betterway OS')
    }
  })

  await m.step('notices', () => {
    const post = (title: string, category: string, body: string, days: number, pinned = false) => m.old('announcements', Number(m.rec('announcements', { title, category, body, publish_date: m.d(-days), pinned }).id), days)
    post('Check in with a live photo', 'Policy', 'Open "Check In" when you arrive, take the photo with the hand sign and scan the code on the reception screen. If you start the day outside, a manager looks at it first. Going to a bank or a client later? Start it under "Bank & Client Visits".', 20, true)
    post('Emirates NBD: new five-year fixed rate', 'Bank Rate Alert', 'The five-year fixed rate for salaried residents changes on the first of the month. Send files you want at the old rate this week.', 3)
    post('Team lunch on Thursday', 'Announcement', 'At 13:30 in the meeting room. Tell Priya if you eat vegetarian.', 1)
  })

}
