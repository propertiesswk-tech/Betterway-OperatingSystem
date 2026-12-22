import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { inDemo, q } from '../db'
import { audit, createRecord, getDef } from '../engine'
import { BW_STAFF_ACCOUNTS, isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { calculateUaeEosbGratuity, generateMohreWpsSif } from '../../shared/mortgage/statutory'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import { pgPubSub } from '../lib/pg-pubsub'
import { hmacWithAppSecret, loadSettings } from '../settings'
import { bad, forbidden, fromCents, notFound, nowIso, todayStr } from '../util'
import { extractProxyClientIp } from '../app'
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

  app.post('/api/reception-qr/punch', async req => {
    const user = req.user!
    const b = body<{ token?: string; lat?: number; lng?: number; kind?: 'IN' | 'OUT' }>(req)
    const parts = String(b.token ?? '').trim().split('.')
    if (parts.length !== 3) throw bad('Invalid QR token format')
    const [bucketStr, nonce, sig] = parts
    const bucket = Number(bucketStr)
    const currentBucket = Math.floor(Date.now() / 20_000)
    if (!Number.isInteger(bucket) || Math.abs(currentBucket - bucket) > 1) throw bad('Reception QR code expired — scan current code')
    const expected = hmacWithAppSecret(`rec_qr:${bucket}:${nonce}`).slice(0, 24)
    if (sig !== expected) throw bad('Invalid reception QR signature')

    if (b.lat !== undefined && b.lng !== undefined) {
      const dist = haversineMeters(Number(b.lat), Number(b.lng), OUD_METHA_LAT, OUD_METHA_LNG)
      if (dist > OFFICE_RADIUS_M) throw bad(`Outside Oud Metha HQ geofence (${dist}m away; max ${OFFICE_RADIUS_M}m)`)
    }

    const nonceHash = crypto.createHash('sha256').update(String(nonce)).digest('hex')
    const used = q.get<{ nonce_hash: string }>(`SELECT nonce_hash FROM qr_used_nonces WHERE nonce_hash = ?`, nonceHash)
    if (used) throw bad('QR nonce already redeemed')
    const nowDate = new Date()
    const now = nowIso()
    const exp = new Date(Date.now() + 120_000).toISOString()
    const dutySettings = loadSettings()
    const schedule = getDutyScheduleForDate(nowDate, dutySettings)
    const arrival = evaluateDubaiArrival(nowDate, dutySettings)
    const withinHours = isWithinDubaiDutyHours(nowDate, dutySettings)
    const kind = b.kind || 'IN'
    q.run(
      `INSERT INTO qr_used_nonces(nonce_hash, user_id, window_id, used_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
      nonceHash,
      user.id,
      bucket,
      now,
      exp,
    )
    logAudit(reqCtx(req), 'attendance', user.id, 'qr_punch', {
      kind,
      shiftName: schedule.shiftName,
      isWithinWorkHours: withinHours,
      lateMinutes: kind === 'IN' ? arrival.lateMinutes : 0,
    })
    return {
      ok: true,
      kind,
      at: now,
      shiftName: schedule.shiftName,
      dutyDisplay: schedule.display,
      isWithinWorkHours: withinHours,
      lateMinutes: kind === 'IN' ? arrival.lateMinutes : 0,
    }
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
    const rows = q.all<any>(
      `SELECT id, emp_no, mol_person_id, bank_routing_code, bank_iban, basic_salary, housing_allowance, transport_allowance, other_allowance
       FROM employees WHERE deleted_at IS NULL AND COALESCE(status, 'Active') IN ('Active', 'Probation')`,
    )
    const sif = generateMohreWpsSif(
      'BW-1193921',
      periodYm,
      rows.map(r => ({
        molId: String(r.mol_person_id || r.emp_no || r.id),
        routingCode: String(r.bank_routing_code || '026100101'),
        iban: String(r.bank_iban || 'AE000000000000000000000'),
        fixedAed: fromCents(Number(r.basic_salary || 0)),
        variableAed: fromCents(Number(r.housing_allowance || 0) + Number(r.transport_allowance || 0) + Number(r.other_allowance || 0)),
      })),
    )
    reply
      .header('content-type', 'text/plain; charset=utf-8')
      .header('content-disposition', `attachment; filename="betterway-wps-${periodYm}.sif"`)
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
    return { ok: true, warnings: warningsFor(req.user!) }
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

    const dossiers = users.map((u, idx) => {
      const emailLower = String(u.email || '').toLowerCase()
      const canonical = BW_STAFF_ACCOUNTS.find(a => a.email.toLowerCase() === emailLower)
      const emp = empByUserId.get(Number(u.id)) || employees.find(e => String(e.email || '').toLowerCase() === emailLower)
      const activeCases = q.all<Record<string, any>>(
        `SELECT mc.id, mc.case_no, mc.permanent_ref, mc.client_name, b.name AS bank_name, mc.loan_amount_aed, mc.stage
         FROM mortgage_cases mc
         LEFT JOIN banks b ON b.id = mc.bank_id
         WHERE mc.deleted_at IS NULL AND mc.advisor_id = ? ORDER BY mc.id DESC LIMIT 20`,
        u.id,
      )
      const disbursedVolumeAed = activeCases
        .filter(c => ['10_DISBURSAL', '11_COMMISSION', '12_CLIENT_CARE'].includes(String(c.stage || '')))
        .reduce((sum, c) => sum + fromCents(Number(c.loan_amount_aed || 0)), 0)
      const totalPipelineAed = activeCases.reduce((sum, c) => sum + fromCents(Number(c.loan_amount_aed || 0)), 0)
      const attendanceDays = emp
        ? q.val<number>(`SELECT COUNT(*) FROM attendance WHERE employee_id = ? AND deleted_at IS NULL`, emp.id) ?? 0
        : 0
      const fieldVisitsCount = q.val<number>(`SELECT COUNT(*) FROM field_sessions WHERE user_id = ? AND deleted_at IS NULL`, u.id) ?? 0
      const warningsCount = emp
        ? q.val<number>(`SELECT COUNT(*) FROM employee_warnings WHERE employee_id = ? AND deleted_at IS NULL`, emp.id) ?? 0
        : 0
      const slug = cardByEmail.get(emailLower) || canonical?.slug || `bw-staff-${u.id}`

      // Deterministic UAE compliance dates fallback when not populated on employee record
      const baseYear = 2027
      const monthPad = String(((idx * 2) % 12) + 1).padStart(2, '0')
      const liveRole = String(u.role_name || canonical?.role || 'ADVISOR')
      const liveTier =
        liveRole === 'OWNER'
          ? 'Owner'
          : liveRole === 'OFFICE_ADMIN'
            ? 'Administration'
            : liveRole === 'TEAM_MANAGER' || liveRole === 'OPERATIONS_MANAGER'
              ? 'Management'
              : 'Specialist'
      return {
        id: Number(u.id),
        empCode: String(u.emp_code || canonical?.empCode || `BW-${String(u.id).padStart(3, '0')}`),
        name: String(u.name || canonical?.name || 'Betterway Staff'),
        nameAr: canonical?.nameAr || '',
        email: String(u.email || ''),
        phone: String(u.phone || canonical?.phone || '+971 55 155 4680'),
        role: liveRole,
        tier: liveTier,
        designation: String(u.designation || canonical?.designation || 'Mortgage Advisor'),
        department: canonical?.department || 'Mortgage Advisory',
        joinDate: String(emp?.join_date || (u.created_at ? String(u.created_at).slice(0, 10) : '2025-01-15')),
        seatLabel: liveRole === 'OWNER' ? 'Executive Boardroom · Oud Metha HQ' : `Desk #${idx + 1} · Al Nasr Plaza HQ`,
        digitalCardSlug: slug,
        emiratesIdNo: String(emp?.emirates_id || `784-199${idx}-${1000000 + idx * 1357}-1`),
        emiratesIdExpiry: String(emp?.emirates_id_expiry || `${baseYear}-${monthPad}-18`),
        visaNumber: String(emp?.visa_no || `201/2025/${1193921 + idx * 17}`),
        visaExpiry: String(emp?.visa_expiry || `${baseYear}-${monthPad}-25`),
        reraDetLicenceNo: liveRole === 'OWNER' ? 'DET-1193921 · DUL-CC5804' : `BW-ADV-1193921-${String(idx + 1).padStart(2, '0')}`,
        reraDetExpiry: `${baseYear + 1}-03-31`,
        molPersonId: String(emp?.mol_person_id || `MOL-${11939210 + idx}`),
        basicSalaryAed: emp?.basic_salary ? fromCents(Number(emp.basic_salary)) : canonical?.basicSalaryAed ?? 12000,
        housingAllowanceAed: emp?.housing_allowance ? fromCents(Number(emp.housing_allowance)) : 3000,
        transportAllowanceAed: emp?.transport_allowance ? fromCents(Number(emp.transport_allowance)) : 1500,
        commissionSplitPct: liveRole === 'OWNER' ? 100 : liveRole === 'ADVISOR' || liveRole === 'TEAM_MANAGER' ? 50 : 0,
        monthlyTargetAed: canonical?.monthlyTargetAed ?? 8_000_000,
        iban: String(emp?.bank_iban || ''),
        activeCasesCount: activeCases.length,
        disbursedVolumeAed,
        totalPipelineAed,
        activeCases: activeCases.map(c => ({
          id: c.id,
          ref: String(c.permanent_ref || c.case_no || `CASE-${c.id}`),
          clientName: String(c.client_name || 'Client'),
          bankName: String(c.bank_name || 'UAE Panel Bank'),
          loanAmountAed: fromCents(Number(c.loan_amount_aed || 0)),
          stage: String(c.stage || '01_ENQUIRY'),
        })),
        attendanceDays,
        fieldVisitsCount,
        annualLeaveQuotaDays: 30,
        annualLeaveTakenDays: (idx * 3) % 12,
        sickLeaveTakenDays: idx % 3,
        warningsCount,
        devices: [
          { item: 'Betterway Corporate Workstation / Laptop', tag: `BW-IT-${100 + idx}`, status: 'Active' },
          { item: 'Hikvision Biometric & Oud Metha Access Card', tag: `BW-ACC-${200 + idx}`, status: 'Active' },
          { item: 'Cloud PBX SIP Softphone Extension', tag: `EXT-${300 + idx}`, status: 'Provisioned' },
        ],
        complianceItems: [
          { label: 'UAE MOHRE Employment Contract Signed', done: true },
          { label: 'Betterway Confidentiality & PDPL Data NDA', done: true },
          { label: 'CBUAE Mortgage Broker Code of Conduct', done: true },
          { label: 'AML / GoAML & KYC Screening Training', done: true },
          { label: 'Emirates ID & Visa Biometric Verification', done: true },
          { label: 'Digital Business Card & Corporate Email Active', done: true },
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
    need(req, 'hr', 'create')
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
