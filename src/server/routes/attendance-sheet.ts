// The monthly attendance sheet: a row per person and a code per day, corrections by HR, public holidays, and the
// salary deduction that would follow. Staff see their own month; a team leader sees their team's days without pay.
import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { SessionUser } from '../auth'
import { q, tx } from '../db'
import { createRecord, getDef, patchRecord } from '../engine'
import { attendanceMonth, attendancePolicy } from '../domain/attendance-month'
import { pingEntityChange } from '../lib/live-data'
import { notify } from '../notify'
import { getSetting, setSettings } from '../settings'
import { bad, forbidden, r2, toCsv, todayStr } from '../util'
import { logAudit, reqCtx } from './helpers'
import { canSeeTeamDay, roleOf, staffOnly, visibleStaff } from './staff-day'
import { DAY_CODES, DAY_MARKS, type MonthRow } from '../../shared/attendance-month'

/** Who sees everyone's month with pay, and corrects it. */
const HR = new Set(['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'])
const isHr = (u: SessionUser) => HR.has(roleOf(u) ?? '')

export const attendanceSheetRoutes: FastifyPluginAsync = async app => {
  app.get('/api/v1/attendance/month', async (req, reply) => {
    const u = staffOnly(req)
    const qs = (req.query ?? {}) as Record<string, string | undefined>
    const today = todayStr()
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(qs.month ?? '') ? qs.month! : today.slice(0, 7)
    const hr = isHr(u)
    const leads = !hr && canSeeTeamDay(u)
    const seen = new Set(hr ? [] : leads ? visibleStaff(u).map(p => Number(p.id)) : [Number(u.id)])
    const pay = (r: MonthRow) => hr || r.userId === Number(u.id)
    const rows = attendanceMonth(month)
      .filter(r => hr || (r.userId !== null && seen.has(r.userId)))
      .map(r =>
        // What HR is still preparing is not shown to the person before it is approved.
        hr || (pay(r) && r.payStatus !== 'To check')
          ? r
          : pay(r)
            ? { ...r, added: 0, takenOff: 0, net: r2(r.gross - r.deduction) }
            : { ...r, gross: 0, dayPay: 0, deduction: 0, added: 0, takenOff: 0, net: 0, changedAed: 0, payStatus: 'To check' as const },
      )
    if (qs.format === 'csv') {
      const dates = rows[0]?.days.map(d => d.date) ?? []
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="attendance-${month}.csv"`)
      const money = hr ? ['Monthly salary (AED)', 'Days not paid', 'Taken off for days (AED)', 'Added (AED)', 'Taken off (AED)', 'To pay (AED)', 'Salary'] : ['Days not paid']
      return toCsv(
        ['Staff no.', 'Name', 'Designation', ...dates.map(d => d.slice(8)), 'Present', 'Late', 'Late minutes', 'Half days', 'Absent', 'Paid leave', 'Unpaid leave', 'Hours', ...money],
        rows.map(r => [
          r.empNo, r.name, r.designation, ...r.days.map(d => (d.in ? `${d.code} ${d.in}${d.out ? `-${d.out}` : ''}` : d.code)),
          r.present, r.late, r.lateMinutes, r.half, r.absent, r.paidLeave, r.unpaidLeave, r.hours, ...(hr ? [r.gross, r.deductionDays, r.deduction, r.added, r.takenOff, r.net, r.payStatus] : [r.deductionDays]),
        ]),
      )
    }
    const sum = (k: keyof MonthRow) => r2(rows.reduce((s, r) => s + Number(r[k]), 0))
    return {
      ok: true, month, today, scope: hr ? 'everyone' : leads ? 'team' : 'me', canEdit: hr, canSetPolicy: hr && roleOf(u) !== 'HR_MANAGER', seesPay: hr,
      policy: attendancePolicy(), codes: DAY_CODES, marks: DAY_MARKS, rows,
      totals: { present: sum('present'), late: sum('late'), absent: sum('absent'), paidLeave: sum('paidLeave'), unpaidLeave: sum('unpaidLeave'), hours: sum('hours'), gross: sum('gross'), deduction: sum('deduction'), added: sum('added'), takenOff: sum('takenOff'), net: sum('net') },
    }
  })

  /** Correct one day for one person, or make the day a public holiday for everybody. */
  app.post('/api/v1/attendance/month/mark', async req => {
    const u = staffOnly(req)
    if (!isHr(u)) throw forbidden('Only the Owners, HR and the office admin correct attendance')
    const b = z
      .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), employeeId: z.coerce.number().int().positive().nullish(), status: z.enum([...DAY_MARKS, 'Public holiday', 'Working day']), reason: z.string().trim().max(300).default('') })
      .parse(req.body)
    if (b.status === 'Public holiday' || b.status === 'Working day') {
      const p = attendancePolicy()
      setSettings({ attendance_policy: { ...p, holidays: [...p.holidays.filter(d => d !== b.date), ...(b.status === 'Public holiday' ? [b.date] : [])].sort() } })
      logAudit(reqCtx(req), 'attendance', 0, b.status === 'Public holiday' ? 'holiday-set' : 'holiday-removed', { date: b.date }, b.date)
      pingEntityChange('attendance', 'update')
      return { ok: true }
    }
    if (!b.employeeId) throw bad('Choose the person')
    if (b.date > todayStr()) throw bad('This day has not come yet')
    const person = attendanceMonth(b.date.slice(0, 7), { employeeIds: new Set([b.employeeId]) })[0]
    if (!person) throw bad('This person is not on the attendance sheet')
    if (person.userId === Number(u.id) && roleOf(u) !== 'OWNER') throw forbidden('Somebody else corrects your own attendance: ask an Owner')
    tx(() => {
      const row = q.get<{ id: number; note: string | null }>(`SELECT id, note FROM attendance WHERE employee_id = ? AND att_date = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, b.employeeId, b.date)
      const ctx = { ...reqCtx(req), system: true }
      const patch = { status: b.status, checkin_mode: 'Manager Override', note: `${row?.note ? `${row.note}\n` : ''}Set to ${b.status} by ${u.name}${b.reason ? `: ${b.reason}` : ''}`.slice(-1500) }
      if (row) patchRecord(getDef('attendance'), Number(row.id), patch, ctx)
      else createRecord(getDef('attendance'), { employee_id: b.employeeId, att_date: b.date, ...patch }, ctx)
    })
    if (person.userId && person.userId !== Number(u.id)) notify(person.userId, `Your attendance on ${b.date} is now “${b.status}”`, `Changed by ${u.name}${b.reason ? `: ${b.reason}` : ''}`, '/attendance-sheet', 'info')
    return { ok: true }
  })

  app.put('/api/v1/attendance/policy', async req => {
    const u = staffOnly(req)
    if (!isHr(u) || roleOf(u) === 'HR_MANAGER') throw forbidden('Only the Owners and the office admin change the late rule')
    const { latesPerDay } = z.object({ latesPerDay: z.coerce.number().int().min(0).max(31) }).parse(req.body)
    const before = getSetting('attendance_policy') ?? null
    setSettings({ attendance_policy: { ...attendancePolicy(), latesPerDay } })
    logAudit(reqCtx(req), 'attendance', 0, 'late-rule', { before, latesPerDay }, 'Late rule')
    pingEntityChange('attendance', 'update')
    return { ok: true, policy: attendancePolicy() }
  })
}
