import type { FastifyPluginAsync } from 'fastify'
import { q, tx } from '../db'
import {
  createRecord,
  getDef,
  getRecord,
  listRecords,
  maskedFieldsFor,
  maskRecs,
  requestDeleteOrExecute,
  updateRecord,
  type Ctx,
} from '../engine'
import { FORMER_FIELD_LABELS } from '../../shared/entities/former-labels'
import { canViewEmployeeRecords, isOwnerBwUser, ownCasesOnly, ownLeadsOnly } from '../../shared/bw-staff-access'
import { sanitizeSpreadsheetCell } from '../domain/excel-letterhead'
import { bad, forbidden, HttpError, nowIso, parseCsv, toCsv } from '../util'
import { body, idOf, logAudit, need, parseListParams, reqCtx } from './helpers'

const MASTER_GATED_ENTITIES = new Set([
  'banks',
  'bank_products',
  'apl_projects',
  'communities',
  'developers',
  'charge_codes',
  'vat_codes',
  'legal_entities',
])

const HR_SENSITIVE_FIELDS = ['emirates_id', 'passport_no', 'visa_no', 'iban', 'basic_salary', 'allowances', 'bank_name']

function applyRoleScoping(entity: string, ctx: Ctx, rows: Record<string, any>[]): Record<string, any>[] {
  const user = ctx.user
  if (!user) return []

  if (entity === 'employees' && !canViewEmployeeRecords(user)) {
    return rows
      .filter(r => Number(r.user_id) === Number(user.id))
      .map(r => {
        const clone = { ...r }
        for (const f of HR_SENSITIVE_FIELDS) delete clone[f]
        return clone
      })
  }

  if (entity === 'mortgage_cases' && ownCasesOnly(user) && !user.isOwner) {
    return rows.filter(r => Number(r.advisor_id) === Number(user.id) || Number(r.created_by) === Number(user.id))
  }

  if (entity === 'leads' && ownLeadsOnly(user) && !user.isOwner) {
    return rows.filter(r => !r.owner_id || Number(r.owner_id) === Number(user.id) || Number(r.created_by) === Number(user.id))
  }

  return rows
}

export const crudRoutes: FastifyPluginAsync = async app => {
  app.get('/api/e/:entity/lookup', async req => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const query = (req.query ?? {}) as Record<string, any>
    const params = parseListParams({ ...query, pageSize: Math.min(100, Number(query.limit || 40)) })
    const ctx = reqCtx(req)
    const { rows } = listRecords(def, params, ctx, { lookup: true })
    const scoped = applyRoleScoping(entity, ctx, rows)
    const masked = maskRecs(def, scoped, ctx)
    return {
      ok: true,
      items: masked.map(r => ({
        id: r.id,
        label: def.title.map(f => r[f]).filter(Boolean).join(def.titleSep ?? ' ') || `#${r.id}`,
        status: def.statusField ? r[def.statusField] : undefined,
      })),
    }
  })

  app.get('/api/e/:entity/export.csv', async (req, reply) => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    need(req, def.module, 'export')
    const ctx = reqCtx(req)
    const params = parseListParams({ ...(req.query as Record<string, any>), pageSize: 5000 })
    const { rows } = listRecords(def, params, ctx)
    const scoped = applyRoleScoping(entity, ctx, rows)
    const masked = maskRecs(def, scoped, ctx)
    const fields = def.fields.filter(f => !f.hidden && !f.virtual)
    const headers = fields.map(f => f.label)
    const data = masked.map(r => fields.map(f => sanitizeSpreadsheetCell(r[f.name] ?? '')))
    logAudit(ctx, entity, 0, 'export_csv', { count: masked.length })
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${entity}-${nowIso().slice(0, 10)}.csv"`)
    return toCsv(headers, data)
  })

  app.post('/api/e/:entity/import.csv', async (req, reply) => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    need(req, def.module, 'create')
    const b = body<{ csv?: string }>(req)
    const rawCsv = String(b.csv ?? '')
    if (!rawCsv.trim()) throw bad('CSV payload is empty')
    if (rawCsv.length > 2_000_000) throw bad('CSV exceeds 2 MB limit')
    const parsed = parseCsv(rawCsv)
    if (parsed.length < 2) throw bad('CSV must contain a header row and at least one data row')
    if (parsed.length > 501) throw bad('Maximum 500 rows per import batch')

    const headerMap = parsed[0]!.map(h => h.trim().toLowerCase())
    const fieldByHeader = new Map<number, string>()
    for (let i = 0; i < headerMap.length; i++) {
      const h = headerMap[i]!
      const matched =
        def.fields.find(f => f.name.toLowerCase() === h || f.label.toLowerCase() === h) ??
        def.fields.find(f => FORMER_FIELD_LABELS[f.label]?.includes(h))
      if (matched && !matched.readonly && !matched.virtual) fieldByHeader.set(i, matched.name)
    }
    if (!fieldByHeader.size) throw bad('No matching entity columns found in CSV header')

    const ctx = { ...reqCtx(req), many: true }
    if (MASTER_GATED_ENTITIES.has(entity) && !isOwnerBwUser(req.user)) {
      const changeRequestIds: number[] = []
      const now = nowIso()
      for (const row of parsed.slice(1)) {
        const input: Record<string, any> = {}
        for (const [idx, fname] of fieldByHeader.entries()) {
          if (row[idx] !== undefined && row[idx] !== '') input[fname] = row[idx]
        }
        if (!Object.keys(input).length) continue
        const changeId = q.insert(
          `INSERT INTO master_change_requests(entity, action, record_label, payload_json, reason, requested_by, requested_by_name, requested_by_email, status, requested_at, created_at, updated_at)
           VALUES (?, 'create', ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
          entity,
          String(input.name || input.code || entity).slice(0, 120),
          JSON.stringify({ after: input }),
          'CSV Master Registry import proposal',
          req.user!.id,
          req.user!.name,
          req.user!.email,
          now,
          now,
          now,
        )
        changeRequestIds.push(changeId)
      }
      reply.code(202)
      return { ok: true, pendingOwnerApproval: true, changeRequestIds }
    }

    const createdIds: number[] = []
    // All rows or none, so a corrected file can be sent again without doubling the first rows.
    tx(() => {
      for (const [i, row] of parsed.slice(1).entries()) {
        const input: Record<string, any> = {}
        for (const [idx, fname] of fieldByHeader.entries()) {
          if (row[idx] !== undefined && row[idx] !== '') input[fname] = row[idx]
        }
        if (!Object.keys(input).length) continue
        try {
          createdIds.push(Number(createRecord(def, input, ctx).id))
        } catch (err) {
          if (err instanceof HttpError) throw new HttpError(err.status, `Row ${i + 2}: ${err.message}. Nothing was added.`, err.details)
          throw err
        }
      }
    })
    return { ok: true, imported: createdIds.length, ids: createdIds }
  })

  app.post('/api/e/:entity/bulk', async (req, reply) => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    const b = body<{ ids?: unknown[]; action?: string; patch?: Record<string, any>; reason?: string }>(req)
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(idOf).slice(0, 200)
    if (!ids.length) throw bad('Select at least one record')
    const ctx = { ...reqCtx(req), many: ids.length > 1 }

    if (b.action === 'delete') {
      need(req, def.module, 'delete')
      const results = ids.map(id => ({ id, ...requestDeleteOrExecute(def, id, ctx, b.reason || 'Bulk delete') }))
      return { ok: true, count: results.length, results }
    }

    need(req, def.module, 'edit')
    const patch = b.patch ?? {}
    if (!Object.keys(patch).length) throw bad('No update fields specified')

    if (MASTER_GATED_ENTITIES.has(entity) && !isOwnerBwUser(req.user)) {
      const changeRequestIds: number[] = []
      const now = nowIso()
      for (const id of ids) {
        const before = getRecord(def, id, ctx)
        const changeId = q.insert(
          `INSERT INTO master_change_requests(entity, action, record_id, record_label, payload_json, reason, requested_by, requested_by_name, requested_by_email, status, requested_at, created_at, updated_at)
           VALUES (?, 'update', ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
          entity,
          id,
          String(before.name || before.code || `#${id}`).slice(0, 120),
          JSON.stringify({ before, after: patch }),
          String(b.reason || 'Bulk Master Registry update proposal').slice(0, 300),
          req.user!.id,
          req.user!.name,
          req.user!.email,
          now,
          now,
          now,
        )
        changeRequestIds.push(changeId)
      }
      reply.code(202)
      return { ok: true, pendingOwnerApproval: true, changeRequestIds }
    }

    const updated = ids.map(id => updateRecord(def, id, patch, ctx))
    return { ok: true, count: updated.length, rows: updated }
  })

  app.get('/api/e/:entity', async req => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const ctx = reqCtx(req)
    const params = parseListParams((req.query ?? {}) as Record<string, any>)
    const { rows, total } = listRecords(def, params, ctx)
    const scoped = applyRoleScoping(entity, ctx, rows)
    const masked = maskRecs(def, scoped, ctx)
    const maskedFields = maskedFieldsFor(def, ctx)
    return {
      ok: true,
      entity,
      total: masked.length === rows.length ? total : masked.length,
      rows: masked,
      maskedFields,
    }
  })

  app.get('/api/e/:entity/:id', async req => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'view')
    const ctx = reqCtx(req)
    const id = idOf(rawId)
    const rec = getRecord(def, id, ctx)
    const scoped = applyRoleScoping(entity, ctx, [rec])
    if (!scoped.length) throw forbidden('You do not have access to this record')
    const masked = maskRecs(def, scoped, ctx)
    const maskedFields = maskedFieldsFor(def, ctx)
    return { ...masked[0], maskedFields }
  })

  app.post('/api/e/:entity', async (req, reply) => {
    const { entity } = req.params as { entity: string }
    const def = getDef(entity)
    need(req, def.module, 'create')
    const ctx = reqCtx(req)
    const input = body(req)

    if (MASTER_GATED_ENTITIES.has(entity) && !isOwnerBwUser(req.user)) {
      const id = q.insert(
        `INSERT INTO master_change_requests(entity, action, record_label, payload_json, reason, requested_by, requested_by_name, requested_by_email, status, requested_at, created_at, updated_at)
         VALUES (?, 'create', ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
        entity,
        String(input.name || input.code || entity).slice(0, 120),
        JSON.stringify({ after: input }),
        String(input._reason || 'Master registry addition proposal').slice(0, 300),
        req.user!.id,
        req.user!.name,
        req.user!.email,
        nowIso(),
        nowIso(),
        nowIso(),
      )
      reply.code(202)
      return { ok: true, pendingOwnerApproval: true, changeRequestId: id }
    }

    const rec = createRecord(def, input, ctx)
    reply.code(201)
    return rec
  })

  const handleUpdate = async (req: any, reply: any) => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'edit')
    const ctx = reqCtx(req)
    const id = idOf(rawId)
    const input = body(req)

    if (MASTER_GATED_ENTITIES.has(entity) && !isOwnerBwUser(req.user)) {
      const before = getRecord(def, id, ctx)
      const changeId = q.insert(
        `INSERT INTO master_change_requests(entity, action, record_id, record_label, payload_json, reason, requested_by, requested_by_name, requested_by_email, status, requested_at, created_at, updated_at)
         VALUES (?, 'update', ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
        entity,
        id,
        String(before.name || before.code || `#${id}`).slice(0, 120),
        JSON.stringify({ before, after: input }),
        String(input._reason || 'Master registry update proposal').slice(0, 300),
        req.user!.id,
        req.user!.name,
        req.user!.email,
        nowIso(),
        nowIso(),
        nowIso(),
      )
      reply.code(202)
      return { ok: true, pendingOwnerApproval: true, changeRequestId: changeId }
    }

    return updateRecord(def, id, input, ctx)
  }

  app.put('/api/e/:entity/:id', handleUpdate)
  app.patch('/api/e/:entity/:id', handleUpdate)

  app.delete('/api/e/:entity/:id', async req => {
    const { entity, id: rawId } = req.params as { entity: string; id: string }
    const def = getDef(entity)
    need(req, def.module, 'delete')
    const ctx = reqCtx(req)
    const id = idOf(rawId)
    const reason = String((req.query as any)?.reason ?? (req.body as any)?.reason ?? 'Requested delete')
    return { ...requestDeleteOrExecute(def, id, ctx, reason), ok: true }
  })
}
