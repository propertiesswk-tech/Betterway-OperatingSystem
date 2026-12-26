import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { isDemoWorkspace, q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { BW_STAFF_ACCOUNTS, isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { calculateUaeEosbGratuity } from '../../shared/mortgage/statutory'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import { pgPubSub } from '../lib/pg-pubsub'
import { notifyLeadership } from '../notify'
import { hmacWithAppSecret, loadSettings } from '../settings'
import { BW_COMPANY_PHONE } from '../../shared/corporate-footer'
import { bad, forbidden, fromCents, notFound, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
import type { SessionUser } from '../auth'
import { assertRbacPermission, userHasRbacPermission } from '../lib/rbac-enforce'
import { recordAttendance } from './mobile-v1'
import { importLegacyOfficePapers, warningsFor } from './office-records'
import { bankFile } from '../domain/salaries'
import { body, idOf, logAudit, need, reqCtx } from './helpers'
import { monthOf, payerOf } from './salaries'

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

const fieldScope = () => `field-gps:${isDemoWorkspace() ? 'demo' : 'prod'}`

/** The same people the "Visits on the Map" page is open to, on the web and in the app. */
export function seesAllVisits(user: SessionUser): boolean {
  return isOwnerBwUser(user) || ['OPERATIONS_MANAGER', 'TEAM_MANAGER', 'HR_MANAGER'].includes(resolveBwRole(user) ?? '') || userHasRbacPermission(user, 'governance.field_gps_monitor')
}

type VisitUser = { id: number; name: string }
type VisitPoint = { lat?: number; lng?: number; accuracy_m?: number }

/** A field visit, started from the OS or the phone app. */
export function startFieldVisit(
  user: VisitUser,
  b: VisitPoint & { assigned_location?: string; purpose?: string; destination?: string },
  ctx: Parameters<typeof createRecord>[2],
) {
  const location = String(b.assigned_location || b.destination || b.purpose || 'Bank / Client Meeting').trim()
  // Without a location the visit is kept as "not known": writing the office here would be a false record.
  const known = b.lat != null && b.lng != null
  const lat = known ? Number(b.lat) : null
  const lng = known ? Number(b.lng) : null
  if (known && (!Number.isFinite(lat) || !Number.isFinite(lng))) throw bad('Valid GPS coordinates are required')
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
      last_location_at: known ? now : null,
      last_lat: known ? String(lat) : null,
      last_lng: known ? String(lng) : null,
      gps_accuracy_m: known ? Number(b.accuracy_m ?? 20) : null,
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
  notifyLeadership(`SOS: ${user.name} needs help`, String(reason || 'Call them now, then open the map to see where they are.'), '/field-live', 'sos', `sos:${id}`)
}

export const fieldGpsRoutes: FastifyPluginAsync = async app => {
  app.get('/api/field-gps/sessions', async req => {
    const user = req.user!
    const canSeeAll = seesAllVisits(user)
    const rows = canSeeAll
      ? q.all(`SELECT f.*, u.name AS user_name FROM field_sessions f LEFT JOIN users u ON u.id = f.user_id WHERE f.deleted_at IS NULL ORDER BY f.id DESC LIMIT 1000`)
      : q.all(`SELECT f.*, u.name AS user_name FROM field_sessions f LEFT JOIN users u ON u.id = f.user_id WHERE f.deleted_at IS NULL AND f.user_id = ? ORDER BY f.id DESC LIMIT 1000`, user.id)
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
    if (!seesAllVisits(user)) {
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
       FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') IN ('Active', 'On leave', 'Probation') ORDER BY name`,
    )
    return { ok: true, employees }
  })

  app.get('/api/hr/wps/sif', async (req, reply) => {
    need(req, 'hr', 'export')
    // The same file as on Pay Salaries: approved salaries, with the amounts on the payslips.
    const f = bankFile(monthOf((req.query as { month?: string }).month), payerOf(req), reqCtx(req))
    reply.header('content-type', 'text/plain; charset=utf-8').header('content-disposition', `attachment; filename="${f.name}"`)
    return f.content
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
    const email = String(b.email || '').trim().toLowerCase()
    // Without an account the card stands on its own: it never belongs to the person who adds it.
    const owner = Number(b.user_id) || q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND email <> '' AND deleted_at IS NULL AND party_id IS NULL`, email)?.id
    const name = String(b.full_name || '').trim()
    if (!name) throw bad('Enter the name of the person')
    if (owner && q.get(`SELECT id FROM digital_cards WHERE user_id = ? AND deleted_at IS NULL`, owner)) throw bad(`${name} already has a card. Choose the person in the list and press “Edit details”.`)
    const base = String(b.slug || b.card_slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'card'
    const slug = q.get(`SELECT id FROM digital_cards WHERE lower(slug) = ?`, base) ? `${base}-${Date.now().toString(36)}` : base
    const rec = createRecord(
      getDef('digital_cards'),
      {
        slug,
        user_id: owner ?? null,
        full_name: name,
        designation: b.designation || 'Mortgage Advisor',
        email,
        phone: b.phone || BW_COMPANY_PHONE,
        active: true,
        vcard_enabled: true,
      },
      reqCtx(req),
    )
    reply.code(201)
    return { ok: true, card: rec }
  })
}
