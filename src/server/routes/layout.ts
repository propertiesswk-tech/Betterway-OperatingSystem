import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { q, tx } from '../db'
import { audit } from '../engine'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { getSetting, setSettings } from '../settings'
import { HttpError, nowIso, toCsv } from '../util'
import { sanitizeSpreadsheetCell } from '../domain/excel-letterhead'
import { extractProxyClientIp } from '../app'
import { idOf, logAudit, reqCtx } from './helpers'

/** Sections and pages that can never be hidden, so nobody can lock Owners out of controls. */
export const LOCKED_SECTIONS = ['owner_suite', 'admin']
export const LOCKED_ITEMS = ['/owner', '/decisions', '/admin/settings', '/admin/sections', '/customise-ui', '/lists']

const internalPath = z
  .string()
  .trim()
  .max(300)
  .regex(/^\/[A-Za-z0-9/_\-?=&.%]*$/, 'Links must start with /')

const layoutSchema = z.object({
  hidden_sections: z.array(z.string().max(60)).max(100).default([]),
  hidden_items: z.array(z.string().max(300)).max(400).default([]),
  renamed: z.record(z.string().max(60), z.string().trim().min(1).max(60)).default({}),
  custom_sections: z
    .array(
      z.object({
        key: z.string().regex(/^custom_[a-z0-9_]{1,40}$/),
        label: z.string().trim().min(1).max(60),
        blurb: z.string().trim().max(160).default(''),
        items: z
          .array(z.object({ label: z.string().trim().min(1).max(60), to: internalPath, desc: z.string().trim().max(160).default('') }))
          .max(40),
      }),
    )
    .max(30)
    .default([]),
})
export type NavLayout = z.infer<typeof layoutSchema>

export function readLayout(): NavLayout {
  const raw = getSetting('nav_layout')
  const parsed = layoutSchema.safeParse(
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw)
          } catch {
            return {}
          }
        })()
      : raw ?? {},
  )
  return parsed.success ? parsed.data : layoutSchema.parse({})
}

const canEditLayout = (u: any) => isOwnerBwUser(u)
const canManageLists = (u: any) => {
  if (isOwnerBwUser(u)) return true
  const r = resolveBwRole(u)
  return r === 'OFFICE_ADMIN' || r === 'OPERATIONS_MANAGER' || r === 'TEAM_MANAGER'
}
const canDefineLists = (u: any) => isOwnerBwUser(u) || resolveBwRole(u) === 'OFFICE_ADMIN'

const staffOnly = (req: FastifyRequest) => {
  if (!req.user || req.user.party_id) throw new HttpError(403, 'Staff only')
  return req.user
}

const FIELD_TYPES = ['text', 'long_text', 'number', 'money', 'date', 'yes_no', 'choice', 'phone', 'email', 'link'] as const
const fieldSchema = z
  .object({
    key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    label: z.string().trim().min(1).max(60),
    type: z.enum(FIELD_TYPES).default('text'),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  })
  .refine(f => f.type !== 'choice' || f.options.length > 0, { message: 'A choice column needs at least one option' })

const listInputSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  title: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(240).default(''),
  section_key: z.string().max(60).default('tools'),
  visible_to: z.enum(['staff', 'management']).default('staff'),
  fields: z.array(fieldSchema).max(40).optional(),
  columns: z.array(fieldSchema).max(40).optional(),
})

type ListField = z.infer<typeof fieldSchema>

function parseListPayload(rawBody: any) {
  const parsed = listInputSchema.parse(rawBody ?? {})
  const name = parsed.name || parsed.title
  const fields = parsed.fields || parsed.columns
  if (!name) throw new HttpError(400, 'List name/title is required')
  if (!fields || !fields.length) throw new HttpError(400, 'Add at least one column')
  if (new Set(fields.map(f => f.key)).size !== fields.length) {
    throw new HttpError(400, 'Two columns have the same key')
  }
  return {
    name,
    description: parsed.description,
    section_key: parsed.section_key,
    visible_to: parsed.visible_to,
    fields,
  }
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'list'

function listRow(r: any) {
  let fields: ListField[] = []
  try {
    fields = JSON.parse(r.fields_json)
  } catch {
    /* empty */
  }
  return {
    id: r.id,
    key: r.list_key,
    name: r.name,
    title: r.name,
    description: r.description,
    section_key: r.section_key,
    visible_to: r.visible_to,
    fields,
    created_by_name: r.created_by_name,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }
}

function visibleList(req: FastifyRequest, key: string) {
  const user = staffOnly(req)
  const r = q.get<any>(`SELECT * FROM custom_lists WHERE list_key = ? AND deleted_at IS NULL`, key)
  if (!r) throw new HttpError(404, 'This list does not exist or was deleted.')
  if (r.visible_to === 'management' && !canManageLists(user)) {
    throw new HttpError(403, 'This list is for management only.')
  }
  return listRow(r)
}

export function cleanRowData(fields: ListField[], input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) {
    const v = input?.[f.key]
    const empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
    if (empty) {
      if (f.required) throw new HttpError(400, `${f.label} is required.`)
      continue
    }
    if (f.type === 'number' || f.type === 'money') {
      const n = Number(v)
      if (!Number.isFinite(n)) throw new HttpError(400, `${f.label} must be a valid number.`)
      out[f.key] = n
    } else if (f.type === 'yes_no') {
      out[f.key] = Boolean(v === true || v === 'true' || v === 1 || v === '1' || v === 'yes')
    } else if (f.type === 'choice') {
      const s = String(v).trim()
      if (!f.options.includes(s)) throw new HttpError(400, `${f.label}: invalid choice "${s}"`)
      out[f.key] = s
    } else {
      out[f.key] = String(v).trim().slice(0, 2000)
    }
  }
  return out
}

export const layoutRoutes: FastifyPluginAsync = async app => {
  app.get('/api/layout', async req => {
    const user = staffOnly(req)
    return {
      ok: true,
      layout: readLayout(),
      locked_sections: LOCKED_SECTIONS,
      locked_items: LOCKED_ITEMS,
      can_edit: canEditLayout(user),
    }
  })

  app.put('/api/layout', async req => {
    const user = staffOnly(req)
    if (!canEditLayout(user)) throw new HttpError(403, 'Only Owners can edit the navigation layout.')
    const parsed = layoutSchema.parse(req.body ?? {})
    // Strip locked sections & items so Owners can never be locked out
    parsed.hidden_sections = parsed.hidden_sections.filter(s => !LOCKED_SECTIONS.includes(s))
    parsed.hidden_items = parsed.hidden_items.filter(i => !LOCKED_ITEMS.includes(i))
    setSettings({ nav_layout: parsed })
    logAudit(reqCtx(req), 'settings', 0, 'layout_update')
    return { ok: true, layout: parsed }
  })

  app.get('/api/admin/sections', async req => {
    const user = staffOnly(req)
    if (!canManageLists(user)) throw new HttpError(403, 'Management only')
    return {
      ok: true,
      layout: readLayout(),
      locked_sections: LOCKED_SECTIONS,
      locked_items: LOCKED_ITEMS,
      can_edit: canEditLayout(user),
    }
  })

  app.put('/api/admin/sections', async req => {
    const user = staffOnly(req)
    if (!canEditLayout(user)) throw new HttpError(403, 'Only Owners can update locked module sections.')
    const parsed = layoutSchema.parse(req.body ?? {})
    parsed.hidden_sections = parsed.hidden_sections.filter(s => !LOCKED_SECTIONS.includes(s))
    parsed.hidden_items = parsed.hidden_items.filter(i => !LOCKED_ITEMS.includes(i))
    setSettings({ nav_layout: parsed })
    return { ok: true, layout: parsed }
  })

  app.get('/api/lists', async req => {
    const user = staffOnly(req)
    const rows = q.all<any>(`SELECT * FROM custom_lists WHERE deleted_at IS NULL ORDER BY id DESC`)
    const visible = rows.filter(r => r.visible_to !== 'management' || canManageLists(user)).map(listRow)
    return { ok: true, lists: visible, can_define: canDefineLists(user), can_manage: canManageLists(user) }
  })

  app.post('/api/lists', async (req, reply) => {
    const user = staffOnly(req)
    if (!canDefineLists(user)) throw new HttpError(403, 'Only Owners or Office Admin can create a new list.')
    const b = parseListPayload(req.body)
    let key = slug(b.name)
    for (let n = 2; q.get(`SELECT id FROM custom_lists WHERE list_key = ?`, key); n++) {
      key = `${slug(b.name).slice(0, 36)}-${n}`
    }
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO custom_lists(list_key, name, description, section_key, visible_to, fields_json, created_by, created_by_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      key,
      b.name,
      b.description,
      b.section_key,
      b.visible_to,
      JSON.stringify(b.fields),
      user.id,
      user.name,
      now,
      now,
    )
    logAudit(reqCtx(req), 'custom_lists', id, 'create', b, b.name)
    reply.code(201)
    return listRow(q.get(`SELECT * FROM custom_lists WHERE id = ?`, id))
  })

  app.put('/api/lists/:key', async req => {
    const user = staffOnly(req)
    if (!canDefineLists(user)) throw new HttpError(403, 'Only Owners or Office Admin can edit lists.')
    const cur = visibleList(req, (req.params as { key: string }).key)
    const b = parseListPayload(req.body)
    q.run(
      `UPDATE custom_lists SET name = ?, description = ?, section_key = ?, visible_to = ?, fields_json = ?, updated_at = ? WHERE id = ?`,
      b.name,
      b.description,
      b.section_key,
      b.visible_to,
      JSON.stringify(b.fields),
      nowIso(),
      cur.id,
    )
    return listRow(q.get(`SELECT * FROM custom_lists WHERE id = ?`, cur.id))
  })

  app.delete('/api/lists/:key', async req => {
    const user = staffOnly(req)
    if (!canEditLayout(user)) throw new HttpError(403, 'Only Owners can delete custom lists.')
    const cur = visibleList(req, (req.params as { key: string }).key)
    const now = nowIso()
    tx(() => {
      q.run(`UPDATE custom_lists SET deleted_at = ?, list_key = ?, updated_at = ? WHERE id = ?`, now, `${cur.key}~deleted-${cur.id}`, now, cur.id)
      q.run(`UPDATE custom_list_rows SET deleted_at = ? WHERE list_id = ? AND deleted_at IS NULL`, now, cur.id)
    })
    return { ok: true }
  })

  app.get('/api/lists/:key', async req => {
    const list = visibleList(req, (req.params as { key: string }).key)
    const rows = q
      .all<any>(`SELECT * FROM custom_list_rows WHERE list_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 5000`, list.id)
      .map(r => ({
        id: r.id,
        data: (() => {
          try {
            return JSON.parse(r.data_json)
          } catch {
            return {}
          }
        })(),
        created_by_name: r.created_by_name,
        created_at: r.created_at,
        updated_at: r.updated_at,
      }))
    return { ok: true, list, rows, can_manage: canManageLists(req.user), can_define: canDefineLists(req.user) }
  })

  app.get('/api/lists/:key/export.csv', async (req, reply) => {
    const list = visibleList(req, (req.params as { key: string }).key)
    const rows = q.all<any>(`SELECT * FROM custom_list_rows WHERE list_id = ? AND deleted_at IS NULL ORDER BY id`, list.id)
    const headers = [...list.fields.map(f => f.label), 'Added by', 'Added on']
    const data = rows.map(r => {
      let d: any = {}
      try {
        d = JSON.parse(r.data_json)
      } catch {
        /* empty */
      }
      return [
        ...list.fields.map(f => sanitizeSpreadsheetCell(f.type === 'yes_no' ? (d[f.key] ? 'Yes' : 'No') : d[f.key] ?? '')),
        r.created_by_name ?? '',
        String(r.created_at).slice(0, 10),
      ]
    })
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${list.key}.csv"`)
    return toCsv(headers, data)
  })

  app.post('/api/lists/:key/rows', async (req, reply) => {
    const list = visibleList(req, (req.params as { key: string }).key)
    const data = cleanRowData(list.fields, (req.body as any)?.data ?? (req.body as any) ?? {})
    if (!Object.keys(data).length) throw new HttpError(400, 'Fill in at least one column.')
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO custom_list_rows(list_id, data_json, created_by, created_by_name, created_at, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      list.id,
      JSON.stringify(data),
      req.user!.id,
      req.user!.name,
      now,
      req.user!.id,
      now,
    )
    reply.code(201)
    return { ok: true, id, data }
  })

  app.patch('/api/lists/:key/rows/:id', async req => {
    const list = visibleList(req, (req.params as { key: string }).key)
    const rowId = idOf((req.params as { id: string }).id)
    const cur = q.get<any>(`SELECT * FROM custom_list_rows WHERE id = ? AND list_id = ? AND deleted_at IS NULL`, rowId, list.id)
    if (!cur) throw new HttpError(404, 'Row not found')
    const data = cleanRowData(list.fields, (req.body as any)?.data ?? {})
    q.run(`UPDATE custom_list_rows SET data_json = ?, updated_by = ?, updated_at = ? WHERE id = ?`, JSON.stringify(data), req.user!.id, nowIso(), rowId)
    return { ok: true, id: rowId, data }
  })

  app.delete('/api/lists/:key/rows/:id', async req => {
    const list = visibleList(req, (req.params as { key: string }).key)
    const rowId = idOf((req.params as { id: string }).id)
    const cur = q.get<any>(`SELECT * FROM custom_list_rows WHERE id = ? AND list_id = ? AND deleted_at IS NULL`, rowId, list.id)
    if (!cur) throw new HttpError(404, 'Row not found')
    if (Number(cur.created_by) !== Number(req.user!.id) && !canManageLists(req.user)) {
      throw new HttpError(403, 'You can delete only rows you added.')
    }
    q.run(`UPDATE custom_list_rows SET deleted_at = ? WHERE id = ?`, nowIso(), rowId)
    return { ok: true }
  })
}
