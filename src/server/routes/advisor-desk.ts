import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { q } from '../db'
import { forbidden, notFound, nowIso, r2 } from '../util'
import { dubaiDateString } from '../lib/website-security'
import { escapeLike, idOf } from './helpers'
import { canUseAdvisorDesk } from '../../shared/bw-staff-access'
import { MORTGAGE_TYPES, PIPELINE_STAGES } from '../../shared/mortgage/workflow'

const DESK_KINDS = ['case', 'bank_login', 'valuation', 'noc', 'contact'] as const
type DeskKind = (typeof DESK_KINDS)[number]

const createDeskEntrySchema = z.object({
  kind: z.enum(DESK_KINDS),
  title: z.string().trim().max(180).optional(),
  purpose: z.string().trim().max(160).optional(),
  stage: z.string().trim().max(80).optional(),
  status: z.string().trim().max(60).optional(),
  contact_name: z.string().trim().max(120).optional(),
  contact_phone: z.string().trim().max(40).optional(),
  contact_email: z.string().trim().max(160).optional(),
  community: z.string().trim().max(120).optional(),
  project: z.string().trim().max(140).optional(),
  bank_name: z.string().trim().max(80).optional(),
  property_value_aed: z.coerce.number().min(0).max(500_000_000).nullish(),
  loan_amount_aed: z.coerce.number().min(0).max(500_000_000).nullish(),
  ltv_pct: z.coerce.number().min(0).max(100).nullish(),
  scheduled_at: z.string().trim().max(64).nullish(),
  context: z.string().trim().max(2000).optional(),
  outcome: z.string().trim().max(1000).optional(),
  next_step: z.string().trim().max(500).optional(),
  next_step_at: z.string().trim().max(64).nullish(),
})

const patchDeskEntrySchema = createDeskEntrySchema.partial()

function isDeskLeadership(user: any): boolean {
  const role = user?.bw_role ?? user?.role_name
  return Boolean(user?.isOwner || role === 'OPERATIONS_MANAGER' || role === 'TEAM_MANAGER')
}

function computeLtvPct(propVal: number | null | undefined, loanAmt: number | null | undefined, explicitLtv?: number | null): number | null {
  if (explicitLtv !== null && explicitLtv !== undefined && Number.isFinite(explicitLtv)) {
    return r2(explicitLtv)
  }
  if (propVal && propVal > 0 && loanAmt !== null && loanAmt !== undefined && Number.isFinite(loanAmt)) {
    return r2((loanAmt / propVal) * 100)
  }
  return null
}

export const advisorDeskRoutes: FastifyPluginAsync = async app => {
  app.get('/api/advisor-desk/meta', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')
    return {
      ok: true,
      kinds: [
        { key: 'case', label: 'New Case' },
        { key: 'bank_login', label: 'Bank Login' },
        { key: 'valuation', label: 'Valuation' },
        { key: 'noc', label: 'NOC / Trustee' },
        { key: 'contact', label: 'Client / Agent Contact' },
      ],
      statuses: ['Open', 'In Progress', 'Pending Bank', 'Completed', 'Cancelled'],
      stages: PIPELINE_STAGES,
      mortgageTypes: MORTGAGE_TYPES,
      todayDubai: dubaiDateString(),
    }
  })

  app.get('/api/advisor-desk/today', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')

    const qObj = (req.query ?? {}) as Record<string, unknown>
    const leadership = isDeskLeadership(actor)
    const reqUserId = qObj.userId ? Number(qObj.userId) : null
    const filterUserId = leadership && reqUserId && Number.isInteger(reqUserId) ? reqUserId : leadership && qObj.scope === 'team' ? null : actor.id

    const todayDubai = dubaiDateString()
    const dubaiStartIso = new Date(`${todayDubai}T00:00:00+04:00`).toISOString()
    const dubaiEndIso = new Date(`${todayDubai}T23:59:59.999+04:00`).toISOString()
    const dateLike = `${todayDubai}%`

    const todayClause = `( (created_at >= ? AND created_at <= ?) OR COALESCE(scheduled_at, '') LIKE ? OR COALESCE(next_step_at, '') LIKE ? )`
    const rows = filterUserId
      ? q.all<Record<string, any>>(
          `SELECT * FROM advisor_desk_entries
           WHERE deleted_at IS NULL AND user_id = ? AND ${todayClause}
           ORDER BY id DESC LIMIT 300`,
          filterUserId,
          dubaiStartIso,
          dubaiEndIso,
          dateLike,
          dateLike,
        )
      : q.all<Record<string, any>>(
          `SELECT * FROM advisor_desk_entries
           WHERE deleted_at IS NULL AND ${todayClause}
           ORDER BY id DESC LIMIT 300`,
          dubaiStartIso,
          dubaiEndIso,
          dateLike,
          dateLike,
        )

    const counts: Record<DeskKind, number> & { total: number } = {
      case: 0,
      bank_login: 0,
      valuation: 0,
      noc: 0,
      contact: 0,
      total: rows.length,
    }
    let totalLoanVolumeAed = 0
    for (const r of rows) {
      const k = r.kind as DeskKind
      if (k in counts) counts[k]++
      if (Number.isFinite(Number(r.loan_amount_aed))) totalLoanVolumeAed += Number(r.loan_amount_aed)
    }

    return {
      ok: true,
      todayDubai: dubaiDateString(),
      counts,
      totalLoanVolumeAed,
      entries: rows,
    }
  })

  app.get('/api/advisor-desk/entries', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')

    const qObj = (req.query ?? {}) as Record<string, unknown>
    const leadership = isDeskLeadership(actor)
    const clauses: string[] = ['deleted_at IS NULL']
    const args: unknown[] = []

    if (!leadership) {
      clauses.push('user_id = ?')
      args.push(actor.id)
    } else if (qObj.userId && /^\d+$/.test(String(qObj.userId))) {
      clauses.push('user_id = ?')
      args.push(Number(qObj.userId))
    }

    if (qObj.kind && DESK_KINDS.includes(String(qObj.kind) as DeskKind)) {
      clauses.push('kind = ?')
      args.push(String(qObj.kind))
    }
    if (qObj.status) {
      clauses.push('status = ?')
      args.push(String(qObj.status).trim())
    }
    if (qObj.search) {
      const pat = `%${escapeLike(String(qObj.search).trim())}%`
      clauses.push(`(title LIKE ? ESCAPE '\\' OR contact_name LIKE ? ESCAPE '\\' OR community LIKE ? ESCAPE '\\' OR bank_name LIKE ? ESCAPE '\\')`)
      args.push(pat, pat, pat, pat)
    }

    const rows = q.all<Record<string, any>>(
      `SELECT * FROM advisor_desk_entries WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 300`,
      ...args,
    )
    return { ok: true, count: rows.length, entries: rows }
  })

  app.post('/api/advisor-desk/entries', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')

    const parsed = createDeskEntrySchema.parse(req.body ?? {})
    const propVal = parsed.property_value_aed ?? null
    const loanAmt = parsed.loan_amount_aed ?? null
    const ltvPct = computeLtvPct(propVal, loanAmt, parsed.ltv_pct)
    const now = nowIso()
    const autoTitle =
      parsed.title ||
      [parsed.contact_name, parsed.bank_name, parsed.community].filter(Boolean).join(' · ') ||
      `${parsed.kind} entry`

    const id = q.insert(
      `INSERT INTO advisor_desk_entries(
         kind, user_id, title, purpose, stage, status,
         contact_name, contact_phone, contact_email, community, project, bank_name,
         property_value_aed, loan_amount_aed, ltv_pct, scheduled_at,
         context, outcome, next_step, next_step_at, created_at, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      parsed.kind,
      actor.id,
      autoTitle,
      parsed.purpose ?? '',
      parsed.stage ?? (parsed.kind === 'case' ? '01_ENQUIRY' : ''),
      parsed.status ?? 'Open',
      parsed.contact_name ?? '',
      parsed.contact_phone ?? '',
      parsed.contact_email ?? '',
      parsed.community ?? '',
      parsed.project ?? '',
      parsed.bank_name ?? '',
      propVal,
      loanAmt,
      ltvPct,
      parsed.scheduled_at ?? null,
      parsed.context ?? '',
      parsed.outcome ?? '',
      parsed.next_step ?? '',
      parsed.next_step_at ?? null,
      now,
      now,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM advisor_desk_entries WHERE id = ?`, id)!
    return { ok: true, row }
  })

  app.patch('/api/advisor-desk/entries/:id', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')
    const id = idOf((req.params as any).id)
    const existing = q.get<Record<string, any>>(
      `SELECT * FROM advisor_desk_entries WHERE id = ? AND deleted_at IS NULL`,
      id,
    )
    if (!existing) throw notFound('Desk entry not found')
    if (existing.user_id !== actor.id && !isDeskLeadership(actor)) {
      throw forbidden('You can only update your own Advisor Desk entries')
    }

    const parsed = patchDeskEntrySchema.parse(req.body ?? {})
    const propVal = parsed.property_value_aed !== undefined ? parsed.property_value_aed : existing.property_value_aed
    const loanAmt = parsed.loan_amount_aed !== undefined ? parsed.loan_amount_aed : existing.loan_amount_aed
    const ltvPct = computeLtvPct(propVal, loanAmt, parsed.ltv_pct)
    const nextScheduledAt = parsed.scheduled_at !== undefined ? (parsed.scheduled_at || null) : existing.scheduled_at
    const nextStepAt = parsed.next_step_at !== undefined ? (parsed.next_step_at || null) : existing.next_step_at
    const now = nowIso()

    q.run(
      `UPDATE advisor_desk_entries
       SET kind = COALESCE(?, kind),
           title = COALESCE(?, title),
           purpose = COALESCE(?, purpose),
           stage = COALESCE(?, stage),
           status = COALESCE(?, status),
           contact_name = COALESCE(?, contact_name),
           contact_phone = COALESCE(?, contact_phone),
           contact_email = COALESCE(?, contact_email),
           community = COALESCE(?, community),
           project = COALESCE(?, project),
           bank_name = COALESCE(?, bank_name),
           property_value_aed = ?,
           loan_amount_aed = ?,
           ltv_pct = ?,
           scheduled_at = ?,
           context = COALESCE(?, context),
           outcome = COALESCE(?, outcome),
           next_step = COALESCE(?, next_step),
           next_step_at = ?,
           updated_at = ?
       WHERE id = ?`,
      parsed.kind ?? null,
      parsed.title ?? null,
      parsed.purpose ?? null,
      parsed.stage ?? null,
      parsed.status ?? null,
      parsed.contact_name ?? null,
      parsed.contact_phone ?? null,
      parsed.contact_email ?? null,
      parsed.community ?? null,
      parsed.project ?? null,
      parsed.bank_name ?? null,
      propVal ?? null,
      loanAmt ?? null,
      ltvPct,
      nextScheduledAt,
      parsed.context ?? null,
      parsed.outcome ?? null,
      parsed.next_step ?? null,
      nextStepAt,
      now,
      id,
    )

    const row = q.get<Record<string, any>>(`SELECT * FROM advisor_desk_entries WHERE id = ?`, id)!
    return { ok: true, row }
  })

  app.delete('/api/advisor-desk/entries/:id', async req => {
    const actor = req.user!
    if (!canUseAdvisorDesk(actor)) throw forbidden('Advisor Desk access is restricted to Advisory and Management staff')
    const id = idOf((req.params as any).id)
    const existing = q.get<Record<string, any>>(
      `SELECT * FROM advisor_desk_entries WHERE id = ? AND deleted_at IS NULL`,
      id,
    )
    if (!existing) throw notFound('Desk entry not found')
    if (existing.user_id !== actor.id && !isDeskLeadership(actor)) {
      throw forbidden('You can only remove your own Advisor Desk entries')
    }
    q.run(`UPDATE advisor_desk_entries SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    return { ok: true, deleted: true, id }
  })
}
