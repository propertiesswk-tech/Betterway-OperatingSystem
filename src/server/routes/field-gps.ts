import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { inDemo, q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { BW_STAFF_ACCOUNTS, isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { calculateUaeEosbGratuity, generateMohreWpsSif, isValidUaeIban } from '../../shared/mortgage/statutory'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import { pgPubSub } from '../lib/pg-pubsub'
import { notifyLeadership } from '../notify'
import { hmacWithAppSecret, loadSettings } from '../settings'
import { bad, forbidden, fromCents, notFound, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import { assertRbacPermission } from '../lib/rbac-enforce'
import { recordAttendance } from './mobile-v1'
import { importLegacyOfficePapers, warningsFor } from './office-records'
import { body, idOf, logAudit, need, reqCtx } from './helpers'

const OUD_METHA_LAT = 25.2397
const OUD_METHA_LNG = 55.3119
const OFFICE_RADIUS_M = 250

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

const fieldScope = () => `field-gps:${inDemo() ? 'demo' : 'prod'}`

type VisitUser = { id: number; name: string }
type VisitPoint = { lat?: number; lng?: number; accuracy_m?: number }

/** A field visit, started from the OS or the phone app. */
export function startFieldVisit(
  user: VisitUser,
  b: VisitPoint & { assigned_location?: string; purpose?: string; destination?: string },
  ctx: Parameters<typeof createRecord>[2],
) {
  const location = String(b.assigned_location || b.destination || b.purpose || 'Bank / Client Meeting').trim()
  const lat = Number(b.lat ?? OUD_METHA_LAT)
  const lng = Number(b.lng ?? OUD_METHA_LNG)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw bad('Valid GPS coordinates are required')
  const now = nowIso()
  const rec = createRecord(
    getDef('field_sessions'),
    {
      employee_id: q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, user.id) ?? null,
      user_id: user.id,
      duty_date: todayStr(),
      scheduled_start: now,
      scheduled_end: new Date(Date.now() + 8 * 3600_000).toISOString(),
      started_at: now,
      status: 'Active (On Duty)',
      assigned_location: location,
      last_location_at: now,
      last_lat: String(lat),
      last_lng: String(lng),
      gps_accuracy_m: Number(b.accuracy_m ?? 20),
      notes: b.purpose || '',
    },
    // Every member of staff may record their own visit, whatever their HR rights.
    { ...ctx, system: true },
  )
  void pgPubSub.publish(fieldScope(), { type: 'start', sessionId: rec.id, userId: user.id, userName: user.name, lat, lng, location })
  return rec
}

/** Changes one of the person's own open visits. */
function changeVisit(user: VisitUser, id: number, set: string, ...values: unknown[]): void {
  const res = q.run(`UPDATE field_sessions SET ${set}, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL`, ...values, nowIso(), id, user.id)
  if (!res.changes) throw notFound('Visit not found')
}

export function pingFieldVisit(user: VisitUser, id: number, b: VisitPoint): void {
  const lat = Number(b.lat)
  const lng = Number(b.lng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw bad('Valid lat and lng required')
  const now = nowIso()
  changeVisit(user, id, 'last_lat = ?, last_lng = ?, gps_accuracy_m = ?, last_location_at = ?', String(lat), String(lng), Number(b.accuracy_m ?? 20), now)
  void pgPubSub.publish(fieldScope(), { type: 'ping', sessionId: id, userId: user.id, lat, lng, at: now })
}

export function endFieldVisit(user: VisitUser, id: number, outcome?: string): void {
  const now = nowIso()
  changeVisit(user, id, `status = 'Completed (Off Duty)', notes = COALESCE(?, notes), ended_at = ?`, outcome ? String(outcome) : null, now)
  void pgPubSub.publish(fieldScope(), { type: 'complete', sessionId: id, userId: user.id, at: now })
}

export function sosFieldVisit(user: VisitUser, id: number, reason?: string): void {
  changeVisit(user, id, `status = 'SOS Emergency Active', sos_triggered = 1, sos_reason = ?`, String(reason || 'Emergency SOS activated'))
  void pgPubSub.publish(fieldScope(), { type: 'sos', sessionId: id, userId: user.id, userName: user.name, at: nowIso() })
  // The Owners and managers are alerted on their screens and phones, whether or not they have the map open.
  notifyLeadership(`SOS: ${user.name} needs help`, String(reason || 'Call them now, then open the map to see where they are.'), '/field-live-map', 'sos', `sos:${id}`)
}

export const fieldGpsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/field-gps/sessions', async req => {
    const user = req.user!
    const role = resolveBwRole(user)
    const canSeeAll = isOwnerBwUser(user) || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER' || role === 'HR_MANAGER'
    const rows = canSeeAll
      ? q.all(`SELECT * FROM field_sessions WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 200`)
      : q.all(`SELECT * FROM field_sessions WHERE deleted_at IS NULL AND user_id = ? ORDER BY id DESC LIMIT 100`, user.id)
    return { ok: true, sessions: rows }
  })

  app.post('/api/field-gps/start', async (req, reply) => {
    const rec = startFieldVisit(req.user!, body(req), reqCtx(req))
    reply.code(201)
    return { ok: true, id: rec.id, session: rec }
  })

  app.post('/api/field-gps/:id/ping', async req => {
    pingFieldVisit(req.user!, idOf((req.params as { id: string }).id), body(req))
    return { ok: true }
  })

  app.post('/api/field-gps/:id/complete', async req => {
    endFieldVisit(req.user!, idOf((req.params as { id: string }).id), body<{ outcome_notes?: string }>(req).outcome_notes)
    return { ok: true, status: 'Completed (Off Duty)' }
  })

  app.post('/api/field-gps/:id/sos', async req => {
    sosFieldVisit(req.user!, idOf((req.params as { id: string }).id), body<{ reason?: string }>(req).reason)
    return { ok: true, status: 'SOS Emergency Active' }
  })

  app.get('/api/field-gps/stream', async (req, reply) => {
    const user = req.user!
    const role = resolveBwRole(user)
    if (!isOwnerBwUser(user) && role !== 'OPERATIONS_MANAGER' && role !== 'TEAM_MANAGER' && role !== 'HR_MANAGER') {
      throw forbidden('Live GPS dispatch monitor is restricted to Management')
    }
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, at: nowIso() })}\n\n`)
    const unsub = pgPubSub.subscribe(fieldScope(), ev => {
      reply.raw.write(`event: gps\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 25_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsub()
    })
  })

  app.get('/api/reception-qr/token', async req => {
    const role = resolveBwRole(req.user!)
    if (!isOwnerBwUser(req.user) && role !== 'OFFICE_ADMIN' && role !== 'HR_MANAGER' && role !== 'OPERATIONS_MANAGER') {
      throw forbidden('Reception kiosk QR display is restricted to Office Admin / HR / Owners')
    }
    const bucket = Math.floor(Date.now() / 20_000)
    const nonce = crypto.randomBytes(8).toString('hex')
    const sig = hmacWithAppSecret(`rec_qr:${bucket}:${nonce}`).slice(0, 24)
    return { ok: true, token: `${bucket}.${nonce}.${sig}`, ttlSeconds: 20 }
  })

  // The reception screen's own Check In button: the same attendance record as a scan from the phone app.
  app.post('/api/reception-qr/punch', async (req, reply) => {
    const b = body<{ token?: string; lat?: number; lng?: number; kind?: 'IN' | 'OUT' }>(req)
    const token = String(b.token ?? '').trim()
    if (!token) throw bad('Scan or enter the reception code first')
    const res = await recordAttendance(
      req,
      reply,
      b.kind === 'OUT' ? { action: 'checkout' } : { qrToken: token, latitude: b.lat, longitude: b.lng },
    )
    return { ...res, kind: b.kind === 'OUT' ? 'OUT' : 'IN' }
  })

  app.get('/api/hr/wps', async req => {
    need(req, 'hr', 'view')
    const employees = q.all(
      `SELECT id, emp_no, name, designation, bank_routing_code, bank_iban, mol_person_id, basic_salary, housing_allowance, transport_allowance, other_allowance, status
       FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') IN ('Active', 'Probation') ORDER BY id ASC`,
    )
    return { ok: true, employees }
  })

  app.get('/api/hr/wps/sif', async (req, reply) => {
    need(req, 'hr', 'export')
    const query = (req.query ?? {}) as { month?: string }
    const periodYm = query.month || todayStr().slice(0, 7)
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodYm)) throw bad('Choose the salary month as YYYY-MM')
    const settings = loadSettings()
    const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
    const employerId = digits(settings.wps_employer_id)
    const employerRouting = digits(settings.hr_wps_bank_routing || settings.wps_bank_routing)
    const rows = q.all<Record<string, any>>(
      `SELECT id, emp_no, name, mol_person_id, bank_routing_code, bank_iban, basic_salary, housing_allowance, transport_allowance, other_allowance
       FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') IN ('Active', 'Probation', 'On leave') ORDER BY id`,
    )
    // A wrong or made-up number would be rejected by the bank or pay the wrong account, so nothing is filled in here.
    const missing: string[] = []
    if (employerId.length < 1 || employerId.length > 13) missing.push('the company’s MOHRE employer number (Admin, HR settings)')
    if (employerRouting.length !== 9) missing.push('the company bank’s 9-digit routing code (Admin, HR settings)')
    const paid = rows.filter(r => Number(r.basic_salary || 0) + Number(r.housing_allowance || 0) + Number(r.transport_allowance || 0) + Number(r.other_allowance || 0) > 0)
    for (const r of paid) {
      const gaps = [
        digits(r.mol_person_id).length === 14 ? '' : 'MOHRE person number (14 digits)',
        digits(r.bank_routing_code).length === 9 ? '' : 'bank routing code (9 digits)',
        isValidUaeIban(String(r.bank_iban || '')) ? '' : 'IBAN',
      ].filter(Boolean)
      if (gaps.length) missing.push(`${r.name}: ${gaps.join(', ')}`)
    }
    if (!paid.length) missing.push('at least one employee with a salary')
    if (missing.length) throw bad(`The salary file cannot be made yet. Add: ${missing.join('; ')}.`)
    const sif = generateMohreWpsSif(
      employerId.padStart(13, '0'),
      periodYm,
      paid.map(r => ({
        molId: digits(r.mol_person_id),
        routingCode: digits(r.bank_routing_code),
        iban: String(r.bank_iban).replace(/\s+/g, '').toUpperCase(),
        fixedAed: fromCents(Number(r.basic_salary || 0) + Number(r.housing_allowance || 0) + Number(r.transport_allowance || 0) + Number(r.other_allowance || 0)),
        variableAed: 0,
      })),
      employerRouting,
    )
    logAudit(reqCtx(req), 'employees', 0, 'wps_file', { period: periodYm, employees: paid.length })
    const stamp = new Date(Date.now() + 4 * 3600_000).toISOString().replace(/\D/g, '').slice(2, 14)
    reply
      .header('content-type', 'text/plain; charset=utf-8')
      .header('content-disposition', `attachment; filename="${employerId.padStart(13, '0')}${stamp}.SIF"`)
    return sif
  })

  app.post('/api/hr/eosb', async req => {
    need(req, 'hr', 'view')
    const b = body<{ basicSalaryAed?: number; yearsOfService?: number }>(req)
    const gratuityAed = calculateUaeEosbGratuity(Number(b.basicSalaryAed || 0), Number(b.yearsOfService || 0))
    return { ok: true, gratuityAed }
  })

  app.get('/api/warnings', async req => {
    importLegacyOfficePapers()
    const role = resolveBwRole(req.user!)
    const manages = isOwnerBwUser(req.user) || role === 'HR_MANAGER' || role === 'OFFICE_ADMIN'
    // The employee never receives management's own notes about them.
    const warnings = warningsFor(req.user!).map(({ owner_notes, ...w }) => (manages ? { ...w, owner_notes } : w))
    return { ok: true, manages, warnings }
  })

  app.post('/api/warnings', async (req, reply) => {
    const role = resolveBwRole(req.user!)
    if (!isOwnerBwUser(req.user) && role !== 'HR_MANAGER' && role !== 'OFFICE_ADMIN') {
      throw forbidden('Only HR, the office admin and owners can issue staff warnings')
    }
    const b = body<Record<string, any>>(req)
    const name = String(b.employee_name || b.staff_name || '').trim()
    if (!name) throw bad('Choose the staff member')
    const emp = b.employee_id
      ? q.get<Record<string, any>>(`SELECT id, user_id FROM employees WHERE id = ? AND deleted_at IS NULL`, Number(b.employee_id))
      : b.user_id
        ? q.get<Record<string, any>>(`SELECT id, user_id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, Number(b.user_id))
        : undefined
    const { staff_name: _s, reason, severity: _v, user_id: _u, ...rest } = b
    const rec = createRecord(
      getDef('employee_warnings'),
      {
        ...rest,
        employee_name: name,
        employee_id: emp?.id ?? null,
        category: b.category || 'Other',
        description: b.description || reason,
        issued_by_name: req.user!.name,
        issue_date: b.issue_date || todayStr(),
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, warning: rec }
  })

  app.get('/api/team', async req => {
    const includeExternal = String((req.query as any)?.includeExternal || '') === '1'
    if (req.user?.party_id) {
      // External Inside collaborator only sees internal colleagues they share threads with
      const shared = q.all(
        `SELECT DISTINCT u.id, u.emp_code, u.name, u.email, u.designation, u.department_id, u.phone, u.active, u.party_id, r.name AS role
         FROM users u
         INNER JOIN chat_members cm_peer ON cm_peer.user_id = u.id
         INNER JOIN chat_members cm_me ON cm_me.thread_id = cm_peer.thread_id AND cm_me.user_id = ?
         LEFT JOIN roles r ON r.id = u.role_id
         WHERE u.deleted_at IS NULL AND u.active = 1
         ORDER BY u.id ASC`,
        req.user.id,
      )
      return {
        ok: true,
        members: shared.map((m: any) => ({ ...m, is_external: Boolean(m.party_id) })),
      }
    }
    const members = q.all(
      includeExternal
        ? `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.department_id, u.phone, u.active, u.party_id, p.name AS company_name, r.name AS role
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id
           LEFT JOIN parties p ON p.id = u.party_id
           WHERE u.deleted_at IS NULL AND u.active = 1
           ORDER BY CASE WHEN u.party_id IS NULL THEN 0 ELSE 1 END ASC, u.id ASC`
        : `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.department_id, u.phone, u.active, r.name AS role
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id
           WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL
           ORDER BY u.id ASC`,
    )
    return {
      ok: true,
      members: members.map((m: any) => ({ ...m, is_external: Boolean(m.party_id) })),
    }
  })

  app.get('/api/team/dossiers', async req => {
    if (req.user?.party_id) throw forbidden('Staff only')
    const users = q.all<Record<string, any>>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.department_id, u.phone, u.active, u.created_at, r.name AS role_name
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL
       ORDER BY u.id ASC`,
    )
    const employees = q.all<Record<string, any>>(
      `SELECT * FROM employees WHERE deleted_at IS NULL ORDER BY id ASC`,
    )
    const cards = q.all<Record<string, any>>(
      `SELECT user_id, slug, email FROM digital_cards WHERE deleted_at IS NULL AND active = 1`,
    )
    const empByUserId = new Map<number, Record<string, any>>()
    for (const e of employees) {
      if (e.user_id) empByUserId.set(Number(e.user_id), e)
    }
    const cardByEmail = new Map<string, string>()
    for (const c of cards) {
      if (c.email && c.slug) cardByEmail.set(String(c.email).toLowerCase(), String(c.slug))
    }

    const today = todayStr()
    const yearStart = `${today.slice(0, 4)}-01-01`
    const dossiers = users.map(u => {
      const emailLower = String(u.email || '').toLowerCase()
      const canonical = BW_STAFF_ACCOUNTS.find(a => a.email.toLowerCase() === emailLower)
      const emp = empByUserId.get(Number(u.id)) || employees.find(e => String(e.email || '').toLowerCase() === emailLower)
      const closedStages = `('10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE')`
      const totals = q.get<Record<string, any>>(
        `SELECT SUM(CASE WHEN stage IN ${closedStages} THEN 0 ELSE 1 END) AS open_cases,
                SUM(CASE WHEN stage IN ${closedStages} THEN 0 ELSE COALESCE(loan_amount_aed, 0) END) AS open_amount,
                SUM(CASE WHEN stage IN ${closedStages} THEN COALESCE(loan_amount_aed, 0) ELSE 0 END) AS paid_amount
         FROM mortgage_cases WHERE deleted_at IS NULL AND advisor_id = ?`,
        u.id,
      )
      const activeCases = q.all<Record<string, any>>(
        `SELECT mc.id, mc.case_no, mc.permanent_ref, mc.client_name, b.name AS bank_name, mc.loan_amount_aed, mc.stage
         FROM mortgage_cases mc
         LEFT JOIN banks b ON b.id = mc.bank_id
         WHERE mc.deleted_at IS NULL AND mc.advisor_id = ? AND COALESCE(mc.stage, '') NOT IN ${closedStages} ORDER BY mc.id DESC LIMIT 20`,
        u.id,
      )
      const count = (sql: string, ...args: unknown[]) => Number(q.val<number>(sql, ...args) ?? 0)
      const leaveTaken = (type: string) =>
        emp
          ? count(
              `SELECT COALESCE(SUM(days), 0) FROM leave_requests WHERE employee_id = ? AND type = ? AND status = 'Approved' AND from_date >= ? AND deleted_at IS NULL`,
              emp.id,
              type,
              yearStart,
            )
          : 0
      const auth = emp
        ? q.get<Record<string, any>>(`SELECT * FROM agent_authorisations WHERE employee_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, emp.id)
        : undefined
      const files = q.all<Record<string, any>>(
        `SELECT title, status, expiry_date FROM company_staff_vault_docs WHERE scope = 'staff' AND staff_user_id = ? ORDER BY title LIMIT 40`,
        u.id,
      )
      const assets = emp
        ? q.all<Record<string, any>>(`SELECT name, asset_no, active FROM fixed_assets WHERE assigned_to_id = ? AND deleted_at IS NULL ORDER BY id LIMIT 40`, emp.id)
        : []
      const money = (v: unknown) => (v === null || v === undefined ? null : fromCents(Number(v)))
      const liveRole = String(u.role_name || canonical?.role || 'ADVISOR')
      const liveTier =
        liveRole === 'OWNER'
          ? 'Owner'
          : liveRole === 'OFFICE_ADMIN'
            ? 'Administration'
            : liveRole === 'TEAM_MANAGER' || liveRole === 'OPERATIONS_MANAGER'
              ? 'Management'
              : 'Specialist'
      // Only what is on file. An empty value is shown as "Not on file", never filled in.
      return {
        id: Number(u.id),
        employeeId: emp ? Number(emp.id) : null,
        empCode: String(u.emp_code || emp?.emp_no || canonical?.empCode || ''),
        name: String(u.name || canonical?.name || 'Betterway Staff'),
        nameAr: canonical?.nameAr || '',
        email: String(u.email || ''),
        phone: String(u.phone || emp?.phone || ''),
        role: liveRole,
        tier: liveTier,
        designation: String(u.designation || emp?.designation || canonical?.designation || ''),
        department: canonical?.department || '',
        joinDate: String(emp?.join_date || ''),
        contractType: String(emp?.contract_type || ''),
        digitalCardSlug: cardByEmail.get(emailLower) || '',
        emiratesIdNo: String(emp?.emirates_id || ''),
        emiratesIdExpiry: String(emp?.eid_expiry || ''),
        visaNumber: String(emp?.visa_no || ''),
        visaExpiry: String(emp?.visa_expiry || ''),
        workPermitNo: String(emp?.work_permit_no || emp?.labour_card_no || ''),
        workPermitExpiry: String(emp?.work_permit_expiry || ''),
        passportExpiry: String(emp?.passport_expiry || ''),
        healthCardExpiry: String(emp?.health_card_expiry || ''),
        iloeStatus: String(emp?.iloe_status || ''),
        molPersonId: String(emp?.mol_person_id || ''),
        basicSalaryAed: money(emp?.basic_salary),
        housingAllowanceAed: money(emp?.housing_allowance),
        transportAllowanceAed: money(emp?.transport_allowance),
        otherAllowanceAed: money(emp?.other_allowance),
        commissionSplitPct: emp ? Number(emp.commission_split_advisor_pct ?? 0) : null,
        iban: String(emp?.bank_iban || ''),
        activeCasesCount: Number(totals?.open_cases || 0),
        disbursedVolumeAed: fromCents(Number(totals?.paid_amount || 0)),
        totalPipelineAed: fromCents(Number(totals?.open_amount || 0)),
        activeCases: activeCases.map(c => ({
          id: c.id,
          ref: String(c.permanent_ref || c.case_no || `CASE-${c.id}`),
          clientName: String(c.client_name || 'Client'),
          bankName: String(c.bank_name || ''),
          loanAmountAed: fromCents(Number(c.loan_amount_aed || 0)),
          stage: String(c.stage || '01_ENQUIRY'),
        })),
        attendanceDays: emp ? count(`SELECT COUNT(*) FROM attendance WHERE employee_id = ? AND deleted_at IS NULL`, emp.id) : 0,
        fieldVisitsCount: count(`SELECT COUNT(*) FROM field_sessions WHERE user_id = ? AND deleted_at IS NULL`, u.id),
        annualLeaveQuotaDays: Number(emp?.annual_leave_days ?? 30),
        annualLeaveTakenDays: leaveTaken('Annual'),
        sickLeaveTakenDays: leaveTaken('Sick'),
        warningsCount: emp ? count(`SELECT COUNT(*) FROM employee_warnings WHERE employee_id = ? AND deleted_at IS NULL`, emp.id) : 0,
        assets: assets.map(a => ({ item: String(a.name || ''), tag: String(a.asset_no || ''), status: a.active ? 'In use' : 'Returned' })),
        documents: files.map(d => ({
          title: String(d.title),
          expiry: String(d.expiry_date || ''),
          state: d.expiry_date && String(d.expiry_date) < today ? 'Expired' : d.status === 'verified' ? 'Checked' : 'On file',
        })),
        checks: [
          { label: 'Mortgage rules training passed', done: Boolean(auth?.cbuae_exam_passed) },
          { label: 'Anti-money-laundering and data protection training completed', done: Boolean(auth?.aml_training_completed) },
          { label: 'Code of conduct signed', done: Boolean(auth?.conduct_policy_acknowledged) },
          { label: 'Right to work in the UAE checked', done: Boolean(auth?.work_auth_verified) },
          { label: 'Authorised to advise clients', done: auth?.status === 'Authorised' },
        ],
      }
    })

    return { ok: true, dossiers }
  })

  app.get('/api/digital-cards', async req => {
    const cards = q.all(`SELECT * FROM digital_cards WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 100`)
    return { ok: true, cards }
  })

  app.post('/api/digital-cards', async (req, reply) => {
    // A card is a public page in the company's name, so only Owners, Office Admin and HR issue one.
    assertRbacPermission(req.user, 'governance.hr_360_dossiers')
    const b = body<Record<string, any>>(req)
    const rec = createRecord(
      getDef('digital_cards'),
      {
        slug: b.slug || b.card_slug || `bw-${req.user!.id}-${Date.now()}`,
        user_id: Number(b.user_id || req.user!.id),
        full_name: b.full_name || req.user!.name,
        designation: b.designation || 'Mortgage Advisor',
        email: b.email || req.user!.email,
        phone: b.phone || '+971 55 155 4680',
        active: true,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, card: rec }
  })
}
