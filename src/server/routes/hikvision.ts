import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { q, tx } from '../db'
import { can, createRecord, getDef, SYSTEM_CTX } from '../engine'
import { resolveBwRole } from '../../shared/bw-staff-access'
import { evaluateDubaiArrival, getDutyScheduleForDate, isWithinDubaiDutyHours } from '../../shared/uae-company-standards'
import { loadSettings } from '../settings'
import { bad, forbidden, nowIso, nowLocal } from '../util'
import { extractProxyClientIp } from '../app'
import { assertCookieCsrfIfBrowser } from './helpers'
import {
  clampString,
  dubaiDateString,
  extractRawBody,
  getHikvisionHmacSecret,
  isProdEnv,
  timingSafeStringEqual,
} from '../lib/website-security'

interface HikvisionEventInput {
  employeeNoString: string
  email?: string
  employeeName?: string
  eventTime: string
  deviceSerial: string
  punchState?: string
  verifyMode?: string
  confidence?: number
}

function verifyHikvisionSignature(rawBody: string, headerVal: unknown): { ok: true } | { ok: false; status: number; error: string } {
  const secret = getHikvisionHmacSecret()
  if (!secret) {
    if (isProdEnv()) {
      return { ok: false, status: 503, error: 'Hikvision webhook signing secret not configured' }
    }
    return { ok: false, status: 401, error: 'Missing Hikvision HMAC secret configuration' }
  }
  const raw = String(Array.isArray(headerVal) ? headerVal[0] : headerVal ?? '').trim()
  if (!raw) {
    return { ok: false, status: 401, error: 'Missing X-Betterway-Hikvision-Sig header' }
  }
  const normalized = raw.startsWith('sha256=') ? raw : `sha256=${raw}`
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`
  if (!timingSafeStringEqual(normalized, expected)) {
    return { ok: false, status: 401, error: 'Invalid Hikvision HMAC signature' }
  }
  return { ok: true }
}

function parseHikvisionPayloads(body: unknown): HikvisionEventInput[] {
  if (!body || typeof body !== 'object') return []
  const b = body as Record<string, any>
  const list: Array<Record<string, any>> = Array.isArray(b.events)
    ? b.events
    : Array.isArray(b)
      ? b
      : [b]

  const out: HikvisionEventInput[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const acs = item.AccessControllerEvent && typeof item.AccessControllerEvent === 'object' ? item.AccessControllerEvent : item
    const empNo = clampString(
      acs.employeeNoString ?? acs.employeeNo ?? item.employeeNoString ?? item.empCode ?? item.emp_no ?? '',
      40,
    )
    const email = clampString(acs.email ?? item.email ?? item.workEmail ?? '', 160).toLowerCase()
    if (!empNo && !email) continue
    const eventTime = clampString(item.eventTime ?? item.dateTime ?? acs.time ?? nowIso(), 64)
    const deviceSerial = clampString(
      item.deviceSerial ?? acs.deviceSerialNo ?? acs.serialNo ?? item.deviceId ?? 'HIKVISION-OUDMETHA',
      80,
    )
    out.push({
      employeeNoString: empNo || email,
      email: email || undefined,
      employeeName: clampString(acs.name ?? item.employeeName ?? '', 120) || undefined,
      eventTime,
      deviceSerial,
      punchState: clampString(item.punchState ?? acs.attendanceStatus ?? '', 30) || undefined,
      verifyMode: clampString(item.verifyMode ?? acs.currentVerifyMode ?? '', 30) || undefined,
      confidence: Number.isFinite(Number(item.confidence)) ? Number(item.confidence) : undefined,
    })
  }
  return out
}

export const hikvisionRoutes: FastifyPluginAsync = async app => {
  app.post('/api/v1/attendance/hikvision', async (req, reply) => {
    const rawBody = extractRawBody(req)
    const sigHeader = req.headers['x-betterway-hikvision-sig'] ?? req.headers['x-hikvision-signature']

    if (sigHeader !== undefined && sigHeader !== '') {
      const sigRes = verifyHikvisionSignature(rawBody, sigHeader)
      if (!sigRes.ok) {
        return reply.code(sigRes.status).send({ error: sigRes.error })
      }
    } else if (!req.user) {
      return reply.code(401).send({ error: 'Hikvision HMAC signature or authorized HR/Operations session required' })
    } else {
      assertCookieCsrfIfBrowser(req)
      const role = resolveBwRole(req.user)
      if (!req.user.isOwner && role !== 'OFFICE_ADMIN' && role !== 'HR_MANAGER' && role !== 'OPERATIONS_MANAGER') {
        throw forbidden('HR or Operations authorization required for manual biometric punch recording')
      }
    }

    const events = parseHikvisionPayloads(req.body)
    if (!events.length) {
      throw bad('No valid Hikvision biometric events found in payload (employeeNoString or email is required)')
    }

    const clientIp = extractProxyClientIp(req) || String(req.ip || '127.0.0.1')
    const dutySettings = loadSettings()
    const results = tx(() => {
      const processed: Array<Record<string, unknown>> = []

      for (const ev of events) {
        const parsedMs = Date.parse(ev.eventTime)
        const evMs = Number.isFinite(parsedMs) ? parsedMs : Date.now()
        const evDate = new Date(evMs)
        const workDate = dubaiDateString(evDate)
        const localStamp = nowLocal(evDate)
        const isoStamp = evDate.toISOString()
        const dutySchedule = getDutyScheduleForDate(evDate, dutySettings)
        const arrivalEval = evaluateDubaiArrival(evDate, dutySettings)
        const isWithinWorkHours = isWithinDubaiDutyHours(evDate, dutySettings)
        const empCodeUpper = ev.employeeNoString.toUpperCase()
        const emailLookup = (ev.email || (ev.employeeNoString.includes('@') ? ev.employeeNoString : '')).trim().toLowerCase()

        const emp = q.get<Record<string, any>>(
          `SELECT e.id, e.emp_no, e.name, e.user_id, e.email
           FROM employees e
           LEFT JOIN users u ON u.id = e.user_id
           WHERE e.deleted_at IS NULL
             AND (
               upper(COALESCE(e.emp_no, '')) = ?
               OR upper(COALESCE(u.emp_code, '')) = ?
               OR (? <> '' AND lower(COALESCE(e.email, '')) = ?)
               OR (? <> '' AND lower(COALESCE(u.email, '')) = ?)
             )
           LIMIT 1`,
          empCodeUpper,
          empCodeUpper,
          emailLookup,
          emailLookup,
          emailLookup,
          emailLookup,
        )

        if (!emp) {
          processed.push({
            employeeNoString: ev.employeeNoString,
            matched: false,
            eventKind: 'UNMATCHED_BADGE',
            workDate,
            deviceSerial: ev.deviceSerial,
          })
          continue
        }

        const prevEvent = q.get<Record<string, any>>(
          `SELECT id, check_in_at, check_out_at, qr_token_ref
           FROM attendance_events
           WHERE employee_id = ? AND work_date = ? AND deleted_at IS NULL
           ORDER BY id DESC LIMIT 1`,
          emp.id,
          workDate,
        )

        let eventKind: 'CHECK_IN' | 'CHECK_OUT' | 'DOOR_REENTRY' = 'CHECK_IN'
        if (prevEvent) {
          const refMatch = /:(\d{10,})$/.exec(String(prevEvent.qr_token_ref ?? ''))
          const prevMsFromRef = refMatch ? Number(refMatch[1]) : Number.NaN
          const prevIso = String(prevEvent.check_out_at || prevEvent.check_in_at || '')
          const prevMs = Number.isFinite(prevMsFromRef) ? prevMsFromRef : Date.parse(prevIso)
          if (Number.isFinite(prevMs) && Math.abs(evMs - prevMs) <= 60_000) {
            eventKind = 'DOOR_REENTRY'
          } else {
            eventKind = 'CHECK_OUT'
          }
        }

        const attRow = q.get<Record<string, any>>(
          `SELECT * FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL LIMIT 1`,
          emp.id,
          workDate,
        )

        let attendanceId = attRow?.id as number | undefined
        if (eventKind === 'CHECK_IN') {
          if (!attRow) {
            const isLate = arrivalEval.isLate
            const createdAtt = createRecord(
              getDef('attendance'),
              {
                employee_id: emp.id,
                att_date: workDate,
                check_in: localStamp,
                status: isLate ? 'Late' : 'Present',
                checkin_mode: 'Hikvision Biometric',
                note: `Hikvision ${ev.deviceSerial} (${ev.employeeNoString}) · ${dutySchedule.shiftName}`,
              },
              SYSTEM_CTX,
            )
            attendanceId = createdAtt.id
          }
        } else if (eventKind === 'CHECK_OUT') {
          if (attRow) {
            q.run(
              `UPDATE attendance SET check_out = ?, updated_at = ? WHERE id = ?`,
              localStamp,
              nowIso(),
              attRow.id,
            )
            attendanceId = attRow.id
          } else {
            const createdAtt = createRecord(
              getDef('attendance'),
              {
                employee_id: emp.id,
                att_date: workDate,
                check_out: localStamp,
                status: 'Present',
                checkin_mode: 'Hikvision Biometric',
                note: `Hikvision ${ev.deviceSerial} (${ev.employeeNoString}) · ${dutySchedule.shiftName}`,
              },
              SYSTEM_CTX,
            )
            attendanceId = createdAtt.id
          }
        }

        const lateMinutes = eventKind === 'CHECK_IN' ? arrivalEval.lateMinutes : 0

        const evRec = createRecord(
          getDef('attendance_events'),
          {
            employee_id: emp.id,
            user_id: emp.user_id ?? null,
            work_date: workDate,
            shift_name: dutySchedule.shiftName,
            grace_minutes: dutySchedule.graceMinutes,
            terminal_type: 'Hikvision Biometric',
            qr_token_ref: `${eventKind}:${ev.employeeNoString}:${evMs}`,
            check_in_at: eventKind === 'CHECK_OUT' ? attRow?.check_in ?? null : isoStamp,
            check_out_at: eventKind === 'CHECK_OUT' ? isoStamp : null,
            duty_status: lateMinutes > 0 ? 'Late Arrival' : 'On Duty',
            late_minutes: lateMinutes,
            device_id: ev.deviceSerial,
            client_ip: clientIp,
            notes:
              eventKind === 'DOOR_REENTRY'
                ? `Suppressed door re-entry (<60s after prior punch) on ${ev.deviceSerial}`
                : `Hikvision ${eventKind} (${ev.verifyMode || 'Face/Bio'}) · ${dutySchedule.display}`,
          },
          SYSTEM_CTX,
        )

        processed.push({
          employeeNoString: ev.employeeNoString,
          employeeId: emp.id,
          employeeName: emp.name,
          matched: true,
          eventKind,
          workDate,
          localTime: localStamp,
          shiftName: dutySchedule.shiftName,
          dutyDisplay: dutySchedule.display,
          is_within_work_hours: isWithinWorkHours,
          lateMinutes,
          deviceSerial: ev.deviceSerial,
          attendanceId: attendanceId ?? null,
          attendanceEventId: evRec.id,
        })
      }

      return processed
    })

    return reply.code(201).send({
      ok: true,
      count: results.length,
      results,
    })
  })
}
