// Pay Salaries: look, change, approve, pay, take back, the bank file and the Excel sheet (domain/salaries.ts).
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { approveSalaries, bankFile, carryDifference, type Payer, paySalaries, reopenSalary, salaryMonth, saveLines } from '../domain/salaries'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { isOwnerBwUser } from '../../shared/bw-staff-access'
import { PAY_METHODS } from '../../shared/salary'
import { bad, forbidden, toCsv, todayStr } from '../util'
import { idOf, reqCtx } from './helpers'
import { staffOnly } from './staff-day'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const ids = z.array(z.coerce.number().int().positive()).min(1, 'Choose at least one person').max(500)

export function payerOf(req: FastifyRequest): Payer {
  const u = staffOnly(req)
  if (!userHasRbacPermission(u, 'governance.wps_payroll_eosb')) throw forbidden('Only HR, the office admin and the Owners see the salaries')
  return { id: Number(u.id), name: u.name, email: u.email, owner: isOwnerBwUser(u), canPay: userHasRbacPermission(u, 'governance.salaries_pay') }
}
export const monthOf = (v: unknown): string => {
  const m = String(v || todayStr().slice(0, 7))
  if (!MONTH.test(m)) throw bad('Choose the salary month as YYYY-MM')
  return m
}

export const salariesRoutes: FastifyPluginAsync = async app => {
  const param = (req: FastifyRequest) => monthOf((req.params as { month: string }).month)

  app.get('/api/v1/salaries', async req => ({ ok: true, ...salaryMonth(monthOf((req.query as { month?: string }).month), payerOf(req)) }))

  app.put('/api/v1/salaries/:month/:employeeId', async req => {
    const payer = payerOf(req)
    const b = z
      .object({
        lines: z.array(z.object({ label: z.string().trim().min(2, 'Write what each amount is for').max(120), amountAed: z.coerce.number().finite().min(-1_000_000).max(1_000_000) })).max(20),
        commissionIds: z.array(z.coerce.number().int().positive()).max(100).optional(),
        method: z.enum(PAY_METHODS).default(PAY_METHODS[0]),
        note: z.string().trim().max(500).default(''),
      })
      .parse(req.body)
    const month = param(req)
    saveLines(month, idOf((req.params as { employeeId: string }).employeeId), b, payer, reqCtx(req))
    return { ok: true, ...salaryMonth(month, payer) }
  })

  app.post('/api/v1/salaries/:month/approve', async req => {
    const payer = payerOf(req)
    const month = param(req)
    const approved = approveSalaries(month, z.object({ employeeIds: ids }).parse(req.body).employeeIds, payer, reqCtx(req))
    return { ok: true, approved, ...salaryMonth(month, payer) }
  })

  app.post('/api/v1/salaries/:month/pay', async req => {
    const payer = payerOf(req)
    const month = param(req)
    const b = z.object({ employeeIds: ids, paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the payment day'), reference: z.string().trim().max(80).default('') }).parse(req.body)
    const paid = paySalaries(month, b.employeeIds, b, payer, reqCtx(req))
    return { ok: true, paid, ...salaryMonth(month, payer) }
  })

  app.post('/api/v1/salaries/:month/reopen', async req => {
    const payer = payerOf(req)
    const month = param(req)
    const b = z.object({ employeeId: z.coerce.number().int().positive(), reason: z.string().trim().max(300).default('') }).parse(req.body)
    reopenSalary(month, b.employeeId, b.reason, payer, reqCtx(req))
    return { ok: true, ...salaryMonth(month, payer) }
  })

  app.post('/api/v1/salaries/:month/carry', async req => {
    const payer = payerOf(req)
    const month = param(req)
    const to = carryDifference(month, z.object({ employeeId: z.coerce.number().int().positive() }).parse(req.body).employeeId, payer, reqCtx(req))
    return { ok: true, to, ...salaryMonth(month, payer) }
  })

  app.get('/api/v1/salaries/:month/bank-file', async (req, reply) => {
    const f = bankFile(param(req), payerOf(req), reqCtx(req))
    if ((req.query as { format?: string }).format === 'json') return { ok: true, ...f } // the phone app shares it under its own name
    reply.header('content-type', 'text/plain; charset=utf-8').header('content-disposition', `attachment; filename="${f.name}"`)
    return f.content
  })

  app.get('/api/v1/salaries/:month/sheet', async (req, reply) => {
    const month = param(req)
    const { rows, totals } = salaryMonth(month, payerOf(req))
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="salaries-${month}.csv"`)
    return toCsv(
      ['Staff no.', 'Name', 'Designation', 'Basic (AED)', 'Housing (AED)', 'Transport (AED)', 'Other (AED)', 'Monthly salary (AED)', 'Working days', 'Days not paid', 'Why', 'Taken off for days (AED)', 'Added (AED)', 'Taken off (AED)', 'To pay (AED)', 'Status', 'Paid on', 'Paid by', 'Bank reference', 'Details'],
      [
        ...rows.map(r => [
          r.empNo, r.name, r.designation, r.basicAed, r.housingAed, r.transportAed, r.otherAed, r.gross, r.workingDays, r.daysNotPaid, r.daysWhy, r.attendance, r.additions, r.deductions, r.net, r.status, r.paidOn, r.method, r.reference,
          r.lines.map(l => `${l.label}: ${l.amountAed}`).join('; '),
        ]),
        ['', 'Total', '', '', '', '', '', totals.gross, '', '', '', totals.attendance, totals.additions, totals.deductions, totals.net, '', '', '', '', ''],
      ],
    )
  })
}
