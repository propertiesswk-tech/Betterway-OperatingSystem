// Bulk calling lists. An Owner, the office admin or HR uploads a file of numbers (any size, any columns),
// shares the numbers out to the people who will call, and sees what each person reported on each number. The calls
// themselves are made and reported on the Cold Calling desk and in the phone app: every number of a list is a row there,
// visible to the person it was given to.
import { Readable } from 'node:stream'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { loadUser, type SessionUser } from '../auth'
import { q, tx } from '../db'
import { removeStored } from '../integrations/storage'
import { registerBackgroundJob, startJob } from '../lib/background-jobs'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { sheetRows, UnreadableSheetError, type SheetRow } from '../lib/sheet-stream'
import { registerUploadPurpose, toTempFile } from '../lib/uploads'
import { notify } from '../notify'
import { bad, csvEscape, forbidden, HttpError, notFound, nowIso } from '../util'
import { callablePhone, findColumns, OUTCOME_LABEL, phoneKey, prettyPhone, type ListField, type ListMapping } from '../../shared/calling-lists'
import { callHistory } from './cold-calling'
import { body, logAudit, reqCtx } from './helpers'

export const MANAGE_LISTS = 'crm.calling_lists_manage'
const BATCH = 200
const breathe = () => new Promise<void>((r) => setImmediate(r))
const json = <T>(raw: unknown, fallback: T): T => {
  try {
    return raw ? (JSON.parse(String(raw)) as T) : fallback
  } catch {
    return fallback
  }
}

function manager(req: FastifyRequest): SessionUser {
  const user = req.user
  if (!user) throw new HttpError(401, 'Authentication required')
  if (user.party_id || !userHasRbacPermission(user, MANAGE_LISTS)) throw forbidden('Bulk sheets are for the Owners, HR and the office admin. Managers see their team’s numbers under Team Leads.')
  return user
}

// ---------------------------------------------------------------- import

/** Numbers added before lists existed, or through another screen, get the key duplicates are found by. */
export async function fillPhoneKeys(): Promise<void> {
  for (;;) {
    const rows = q.all<{ id: number; phone: string | null }>(`SELECT id, phone FROM cold_calls WHERE phone_key = '' AND phone IS NOT NULL AND phone <> '' LIMIT 500`)
    if (!rows.length) return
    tx(() => {
      for (const r of rows) q.run(`UPDATE cold_calls SET phone_key = ? WHERE id = ?`, phoneKey(String(r.phone)) || '-', r.id)
    })
    await breathe()
  }
}

interface ListRow {
  id: number
  name: string
  created_by: number | null
  stored_name: string
  mime: string
  file_name: string
  mapping_json: string
  status: string
  columns_json: string
}

const money = (raw: string) => {
  const m = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|m)?/i)
  if (!m) return 0
  const n = Math.round(Number(m[1]) * (/k/i.test(m[2] ?? '') ? 1e3 : /m/i.test(m[2] ?? '') ? 1e6 : 1))
  // Whole dirhams, within what the column holds.
  return n > 0 && n <= 2e9 ? n : 0
}

async function importList(id: number, progress: (text: string) => void): Promise<void> {
  const list = q.get<ListRow>(`SELECT * FROM calling_lists WHERE id = ?`, id)
  if (!list) return
  const chosen = json<ListMapping>(list.mapping_json, {})
  const byHand = Boolean((chosen as { byHand?: boolean }).byHand)
  // A new start, or a second one after the server stopped half-way: nothing of the first stays.
  q.run(`DELETE FROM cold_calls WHERE list_id = ?`, id)
  q.run(`DELETE FROM calling_list_rejects WHERE list_id = ?`, id)
  await fillPhoneKeys()

  const file = await toTempFile(list.stored_name)
  const columns: string[] = byHand ? json<string[]>(list.columns_json, []) : []
  let usedMapping: ListMapping = {}
  let foundPhone = false
  const totals = { rows: 0, imported: 0, duplicates: 0, invalid: 0 }
  let batch: Array<{ row: number; phone: string; key: string; cells: string[]; get: (f: ListField) => string }> = []
  let rejects: Array<{ row: number; reason: string; phone: string; cells: string[] }> = []

  const flush = async () => {
    const now = nowIso()
    tx(() => {
      const keys = [...new Set(batch.map((b) => b.key))]
      // A number someone asked us not to call stays blocked even when its old list was removed.
      const taken = new Map(
        keys.length
          ? q.all<{ phone_key: string; list_name: string | null; status: string; list_id: number | null }>(
              `SELECT phone_key, list_name, status, list_id FROM cold_calls WHERE phone_key IN (${keys.map(() => '?').join(',')}) AND (deleted_at IS NULL OR status = 'dnc')`,
              ...keys,
            ).map((r) => [r.phone_key, r.status === 'dnc' ? 'Asked not to be called' : Number(r.list_id) === id ? 'Already in this file' : `Already in “${r.list_name || 'the call sheet'}”`])
          : [],
      )
      const fresh = batch.filter((b) => {
        const why = taken.get(b.key)
        if (why) {
          rejects.push({ row: b.row, reason: why, phone: b.phone, cells: b.cells })
          totals.duplicates++
          return false
        }
        taken.set(b.key, 'Already in this file')
        return true
      })
      if (fresh.length) {
        const vals: unknown[] = []
        for (const b of fresh) {
          const name = b.get('name').slice(0, 140) || 'Prospect'
          vals.push(list.name, name, name, prettyPhone(b.phone), b.get('email').toLowerCase().slice(0, 160), b.get('company').slice(0, 140), b.get('nationality').slice(0, 80), money(b.get('salary')), b.get('interest').slice(0, 160), money(b.get('loan')), b.get('remarks').slice(0, 2000), b.get('remarks').slice(0, 2000), list.created_by, list.created_by, now, now, id, b.row, b.key, JSON.stringify(b.cells))
        }
        q.run(
          `INSERT INTO cold_calls(list_name, full_name, contact_name, phone, email, company, nationality, monthly_salary_aed, property_interest, loan_amount_aed, particular_remarks, remarks,
             created_by, updated_by, created_at, updated_at, list_id, row_no, phone_key, source_json, status, attempt_count, attempts, version)
           VALUES ${fresh.map(() => `(${'?,'.repeat(20)}'new',0,0,1)`).join(',')}`,
          ...vals,
        )
        totals.imported += fresh.length
      }
      if (rejects.length) {
        q.run(`INSERT INTO calling_list_rejects(list_id, row_no, reason, phone, source_json) VALUES ${rejects.map(() => '(?,?,?,?,?)').join(',')}`, ...rejects.flatMap((r) => [id, r.row, r.reason, r.phone.slice(0, 60), JSON.stringify(r.cells)]))
      }
    })
    batch = []
    rejects = []
    progress(`${totals.rows.toLocaleString('en-US')} rows read, ${totals.imported.toLocaleString('en-US')} numbers added`)
    await breathe()
  }

  /** One sheet: its first rows decide the columns, then every row is taken. */
  let sheetName: string | null = null
  let sample: SheetRow[] = []
  let place: { mapping: ListMapping; at: number[] } | null = null
  const take = (r: SheetRow) => {
    if (!r.cells.some((c) => c?.trim())) return
    totals.rows++
    const { mapping, at } = place!
    const cells: string[] = []
    // Kept in the list's own column order; NUL is refused by the database.
    r.cells.forEach((c, i) => {
      const to = at[i] ?? i
      while (cells.length < to) cells.push('')
      cells[to] = String(c ?? '').replace(/\0/g, '').trim().slice(0, 5000)
    })
    const get = (f: ListField) => (mapping[f] ?? []).map((i) => (r.cells[i] ?? '').replace(/\0/g, '').trim()).filter(Boolean).join(f === 'name' ? ' ' : ' · ')
    const tried = (mapping.phone ?? []).map((i) => r.cells[i] ?? '').filter((c) => c.trim())
    const phone = tried.map(callablePhone).find(Boolean)
    if (phone) batch.push({ row: r.row, phone, key: phoneKey(phone), cells, get })
    else {
      totals.invalid++
      rejects.push({ row: r.row, reason: tried.length ? 'Not a phone number that can be called' : 'No phone number', phone: tried.join(' / '), cells })
    }
  }
  const settle = async () => {
    if (!sample.length) return
    const found = findColumns(sample.map((r) => r.cells))
    if (byHand) found.mapping = chosen
    if (!found.mapping.phone?.length) {
      // A cover sheet or an empty one: nothing to call here.
      if (!columns.length) columns.push(...found.headers)
      sample = []
      place = null
      return
    }
    if (!foundPhone && !byHand) columns.length = 0
    foundPhone = true
    const at = found.headers.map((h, i) => {
      const same = columns.findIndex((c, k) => c === h && (columns.indexOf(h) === k))
      if (same >= 0 && !found.headers.slice(0, i).includes(h)) return same
      columns.push(h)
      return columns.length - 1
    })
    if (!Object.keys(usedMapping).length) usedMapping = Object.fromEntries(Object.entries(found.mapping).map(([f, cols]) => [f, Array.isArray(cols) ? cols.map((c) => at[c] ?? c) : cols])) as ListMapping
    place = { mapping: found.mapping, at }
    for (const r of sample.slice(found.skip)) take(r)
    sample = []
    if (batch.length + rejects.length >= BATCH) await flush()
  }

  try {
    let deciding = true
    for await (const r of sheetRows(file.path, list.mime, list.file_name)) {
      if (r.sheet !== sheetName) {
        await settle()
        sheetName = r.sheet
        place = null
        deciding = true
      }
      if (deciding) {
        sample.push(r)
        if (sample.length >= 200) {
          await settle()
          deciding = false
        }
        continue
      }
      if (!place) continue
      take(r)
      if (batch.length + rejects.length >= BATCH) await flush()
    }
    await settle()
    await flush()
  } catch (err) {
    if (err instanceof UnreadableSheetError) return failed(id, err.message)
    throw err
  } finally {
    file.done()
  }

  const done = foundPhone && totals.imported > 0
  q.run(
    `UPDATE calling_lists SET status = ?, error = ?, progress = '', attempts = 0, columns_json = ?, mapping_json = ?, total_rows = ?, imported = ?, duplicates = ?, invalid = ?, updated_at = ? WHERE id = ?`,
    done ? 'ready' : 'failed',
    done ? '' : !foundPhone ? 'No column with phone numbers was found. Choose the column below.' : totals.duplicates && !totals.invalid ? 'Every number in this file is already on a list.' : 'No number in this file could be added. The rows left out show why.',
    JSON.stringify(columns), JSON.stringify(byHand ? chosen : usedMapping), totals.rows, totals.imported, totals.duplicates, totals.invalid, nowIso(), id,
  )
  const by = list.created_by
  if (by) {
    if (done) notify(by, `${totals.imported.toLocaleString('en-US')} numbers ready to assign`, list.name, `/calling-lists?list=${id}`, 'task', `calling-list-ready:${id}:${nowIso()}`)
    else notify(by, 'A calling list needs you', list.name, `/calling-lists?list=${id}`, 'task', `calling-list-failed:${id}:${nowIso()}`)
  }
}

function failed(id: number, message: string): void {
  q.run(`UPDATE calling_lists SET status = 'failed', progress = '', attempts = 0, error = ?, updated_at = ? WHERE id = ?`, message.slice(0, 400), nowIso(), id)
}

registerBackgroundJob({ table: 'calling_lists', queued: 'queued', working: 'importing', run: importList, failed })

registerUploadPurpose('calling-list', {
  check(user, _target, file) {
    if (user.party_id || !userHasRbacPermission(user, MANAGE_LISTS)) throw forbidden('Bulk sheets are for the Owners, HR and the office admin. Managers see their team’s numbers under Team Leads.')
    if (/\.(exe|msi|apk|dmg|bat|cmd|ps1|sh|js|jar|com|scr|vbs|pdf|png|jpe?g|heic|docx?|mp[34])$/i.test(file.fileName)) throw bad('Upload the list as Excel (.xlsx, .xls), CSV or a text file.')
  },
  finish(req, user, target, file) {
    const now = nowIso()
    const name = String(target.name || '').trim().slice(0, 120) || file.fileName.replace(/\.\w+$/, '').slice(0, 120)
    const id = q.insert(
      `INSERT INTO calling_lists(name, notes, file_name, stored_name, mime, size, status, progress, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'queued', 'Waiting to be read', ?, ?, ?, ?)`,
      name, String(target.notes || '').trim().slice(0, 1000), file.fileName, file.stored, file.mime, file.size, user.id, user.name, now, now,
    )
    logAudit(reqCtx(req), 'calling_lists', id, 'upload', { size: file.size }, name)
    void startJob('calling_lists', id)
    return { listId: id }
  },
})

// ---------------------------------------------------------------- reading

const ACTIVE = `c.deleted_at IS NULL`

function listDto(r: Record<string, any>) {
  return {
    id: Number(r.id), name: String(r.name), notes: String(r.notes || ''), fileName: String(r.file_name || ''), size: Number(r.size || 0), status: String(r.status), progress: String(r.progress || ''), error: String(r.error || ''),
    columns: json<string[]>(r.columns_json, []), mapping: json<ListMapping>(r.mapping_json, {}),
    totalRows: Number(r.total_rows), imported: Number(r.imported), duplicates: Number(r.duplicates), invalid: Number(r.invalid),
    createdByName: String(r.created_by_name || ''), createdAt: String(r.created_at), dncrCheckedAt: r.dncr_checked_at ? String(r.dncr_checked_at) : null, dncrCheckedBy: String(r.dncr_checked_by || ''),
    numbers: Number(r.numbers ?? 0), assigned: Number(r.assigned ?? 0), called: Number(r.called ?? 0), interested: Number(r.interested ?? 0), converted: Number(r.converted ?? 0),
  }
}

const COUNTS = `COUNT(c.id) AS numbers,
  SUM(CASE WHEN c.assigned_to IS NOT NULL THEN 1 ELSE 0 END) AS assigned,
  SUM(CASE WHEN c.status <> 'new' THEN 1 ELSE 0 END) AS called,
  SUM(CASE WHEN c.status = 'interested' THEN 1 ELSE 0 END) AS interested,
  SUM(CASE WHEN c.status = 'converted' THEN 1 ELSE 0 END) AS converted`

function listRow(req: FastifyRequest): Record<string, any> {
  const id = Number((req.params as { id: string }).id)
  const row = Number.isInteger(id) && id > 0 ? q.get<Record<string, any>>(`SELECT * FROM calling_lists WHERE id = ? AND deleted_at IS NULL`, id) : undefined
  if (!row) throw notFound('Calling list not found')
  return row
}

const withCounts = (id: number) => {
  const l = q.get<Record<string, any>>(`SELECT * FROM calling_lists WHERE id = ?`, id)!
  return listDto({ ...l, ...q.get<Record<string, any>>(`SELECT ${COUNTS} FROM cold_calls c WHERE c.list_id = ? AND ${ACTIVE}`, id) })
}

/** The people a number can be given to: staff whose role works the Cold Calling desk. */
function callers(): Array<{ id: number; name: string; role: string }> {
  return q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY name`)
    .map((r) => loadUser(Number(r.id)))
    .filter((u): u is SessionUser => Boolean(u) && userHasRbacPermission(u, 'crm.cold_calling_desk'))
    .map((u) => ({ id: Number(u.id), name: String(u.name), role: String((u as { role_name?: string }).role_name ?? '') }))
}

/** WHERE for the rows screen and the export. */
function rowFilter(listId: number, qs: Record<string, unknown>): { where: string; args: unknown[] } {
  const where = [`c.list_id = ?`, ACTIVE]
  const args: unknown[] = [listId]
  const status = String(qs.status ?? '')
  if (status === 'reported') where.push(`c.status <> 'new'`)
  else if (status && status !== 'all') {
    where.push(`c.status = ?`)
    args.push(status)
  }
  const who = String(qs.assigned ?? '')
  if (who === 'none') where.push('c.assigned_to IS NULL')
  else if (/^\d+$/.test(who)) {
    where.push('c.assigned_to = ?')
    args.push(Number(who))
  }
  const term = String(qs.q ?? '').trim().toLowerCase()
  if (term) {
    const digits = phoneKey(term)
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
    where.push(`(LOWER(COALESCE(c.full_name,'')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(c.source_json,'')) LIKE ? ESCAPE '\\'${digits.length >= 4 ? ` OR c.phone_key LIKE ?` : ''})`)
    args.push(like, like)
    if (digits.length >= 4) args.push(`%${digits}%`)
  }
  return { where: where.join(' AND '), args }
}

const csvName = (name: string) => `attachment; filename="list.csv"; filename*=UTF-8''${encodeURIComponent(`${name}.csv`)}`

export const callingListRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/v1/calling-lists', async (req) => {
    manager(req)
    const lists = q.all<Record<string, any>>(`SELECT * FROM calling_lists WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 500`)
    const counts = new Map(q.all<Record<string, any>>(`SELECT c.list_id, ${COUNTS} FROM cold_calls c WHERE c.list_id IS NOT NULL AND ${ACTIVE} GROUP BY c.list_id`).map((r) => [Number(r.list_id), r]))
    return { ok: true, lists: lists.map((l) => listDto({ ...l, ...counts.get(Number(l.id)), id: l.id })) }
  })

  app.get('/api/v1/calling-lists/people', async (req) => {
    manager(req)
    const open = new Map(q.all<{ uid: number; n: number }>(`SELECT assigned_to AS uid, COUNT(*) AS n FROM cold_calls WHERE deleted_at IS NULL AND status = 'new' AND assigned_to IS NOT NULL GROUP BY assigned_to`).map((r) => [Number(r.uid), Number(r.n)]))
    return { ok: true, people: callers().map((p) => ({ ...p, waiting: open.get(p.id) ?? 0 })) }
  })

  app.get('/api/v1/calling-lists/:id', async (req) => {
    manager(req)
    const row = listRow(req)
    if (row.status === 'queued') void startJob('calling_lists', Number(row.id))
    const people = q.all<Record<string, any>>(
      `SELECT c.assigned_to AS id, u.name, ${COUNTS}, SUM(CASE WHEN c.status IN ('callback','follow_up') THEN 1 ELSE 0 END) AS callbacks, MAX(c.last_report_at) AS last_at
         FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.list_id = ? AND ${ACTIVE} AND c.assigned_to IS NOT NULL GROUP BY c.assigned_to, u.name ORDER BY u.name`,
      row.id,
    )
    const outcomes = q.all<{ status: string; n: number }>(`SELECT c.status, COUNT(*) AS n FROM cold_calls c WHERE c.list_id = ? AND ${ACTIVE} GROUP BY c.status`, row.id)
    return {
      ok: true,
      list: withCounts(Number(row.id)),
      people: people.map((p) => ({ id: Number(p.id), name: String(p.name || 'Former staff'), numbers: Number(p.numbers), called: Number(p.called), interested: Number(p.interested), converted: Number(p.converted), callbacks: Number(p.callbacks), lastAt: p.last_at ? String(p.last_at) : null })),
      outcomes: Object.fromEntries(outcomes.map((o) => [o.status, Number(o.n)])),
    }
  })

  app.get('/api/v1/calling-lists/:id/rows', async (req) => {
    manager(req)
    const list = listRow(req)
    const qs = req.query as Record<string, unknown>
    const { where, args } = rowFilter(Number(list.id), qs)
    const size = 100
    const page = Math.max(1, Math.floor(Number(qs.page)) || 1)
    const total = Number(q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM cold_calls c WHERE ${where}`, ...args)?.n ?? 0)
    // What was reported last comes first when looking at reports; otherwise the file's own order.
    const order = qs.status === 'reported' ? 'c.last_report_at DESC, c.id' : 'c.id'
    const rows = q.all<Record<string, any>>(
      `SELECT c.id, c.row_no, c.full_name, c.phone, c.status, c.assigned_to, u.name AS assigned_name, c.attempt_count, c.particular_remarks, c.callback_at, c.last_report_at, c.permanent_ref, c.source_json
         FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE ${where} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`,
      ...args,
    )
    return {
      ok: true, page, size, pages: Math.max(1, Math.ceil(total / size)), total,
      rows: rows.map((r) => ({
        id: Number(r.id), row: Number(r.row_no), name: String(r.full_name || ''), phone: String(r.phone || ''), status: String(r.status || 'new'), assignedTo: r.assigned_to == null ? null : Number(r.assigned_to), assignedName: String(r.assigned_name || ''),
        attempts: Number(r.attempt_count || 0), remarks: String(r.particular_remarks || ''), callbackAt: r.callback_at ? String(r.callback_at) : null, reportedAt: r.last_report_at ? String(r.last_report_at) : null, ref: String(r.permanent_ref || ''), source: json<string[]>(r.source_json, []),
      })),
    }
  })

  app.get('/api/v1/calling-lists/:id/rows/:rowId', async (req) => {
    manager(req)
    const list = listRow(req)
    const row = q.get<Record<string, any>>(`SELECT * FROM cold_calls WHERE id = ? AND list_id = ? AND deleted_at IS NULL`, Number((req.params as { rowId: string }).rowId) || 0, list.id)
    if (!row) throw notFound('Number not found')
    return { ok: true, ...callHistory(row) }
  })

  /**
   * Shares numbers out. `userIds`: who will call (none: take the numbers back).
   * What: `ids` (the ticked rows), or `from` "unassigned" (default), a person's id, limited to `count` numbers.
   * Numbers taken from a person are those they have not reported on yet. More than one person: shared evenly, in order.
   */
  app.post('/api/v1/calling-lists/:id/assign', async (req) => {
    const actor = manager(req)
    const list = listRow(req)
    if (list.status !== 'ready') throw new HttpError(409, 'Wait until the list has been read')
    const b = body<{ userIds?: unknown; ids?: unknown; from?: unknown; count?: unknown; dncrChecked?: unknown }>(req)
    const allowed = new Map(callers().map((p) => [p.id, p.name]))
    const users = [...new Set(Array.isArray(b.userIds) ? b.userIds.map(Number) : [])]
    for (const u of users) if (!allowed.has(u)) throw bad('Numbers can only be given to active staff who work the Cold Calling desk')
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null
    if (ids && ids.length > 5000) throw bad('Tick up to 5,000 rows, or assign by number of rows')
    if (ids && !ids.length) throw bad('Tick the numbers to assign')
    if (!ids && !users.length && !/^\d+$/.test(String(b.from ?? ''))) throw bad('Choose who will call')
    const from = /^\d+$/.test(String(b.from ?? '')) ? Number(b.from) : null
    const count = b.count == null || b.count === '' ? null : Number(b.count)
    if (count != null && (!Number.isInteger(count) || count <= 0)) throw bad('Enter how many numbers')

    const now = nowIso()
    // Marketing calls may only go to numbers checked against the national Do Not Call Registry, so a manager confirms it once per list.
    if (users.length && !list.dncr_checked_at) {
      if (b.dncrChecked !== true) throw bad('Confirm first that this list was checked against the Do Not Call Registry (DNCR)')
      q.run(`UPDATE calling_lists SET dncr_checked_at = ?, dncr_checked_by = ? WHERE id = ?`, now, String(actor.name || ''), list.id)
    }
    const given = new Map<number, number>()
    let changed = 0
    tx(() => {
      const base = `list_id = ? AND deleted_at IS NULL AND ${from ? `assigned_to = ${from} AND status = 'new'` : 'assigned_to IS NULL'}`
      const set = (who: number | null, where: string, ...args: unknown[]) => {
        const n = q.run(`UPDATE cold_calls SET assigned_to = ?, owner_id = ?, assigned_by = ?, assigned_at = ?, updated_by = ?, updated_at = ?, version = version + 1 WHERE ${where}`, who, who, actor.id, now, actor.id, now, ...args).changes
        changed += n
        if (who) given.set(who, (given.get(who) ?? 0) + n)
      }
      const people = users.length ? users : [null]
      if (ids) {
        // Finished numbers (a lead, or a person who asked not to be called) stay with whoever closed them.
        const open = q.all<{ id: number }>(`SELECT id FROM cold_calls WHERE list_id = ? AND deleted_at IS NULL AND status NOT IN ('converted','dnc') AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, list.id, ...ids).map((r) => Number(r.id))
        people.forEach((who, i) => {
          const part = open.slice(Math.floor((open.length * i) / people.length), Math.floor((open.length * (i + 1)) / people.length))
          if (part.length) set(who, `id IN (${part.map(() => '?').join(',')})`, ...part)
        })
        return
      }
      const free = Number(q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM cold_calls WHERE ${base}`, list.id)?.n ?? 0)
      const total = Math.min(free, count ?? free)
      people.forEach((who, i) => {
        const n = Math.floor((total * (i + 1)) / people.length) - Math.floor((total * i) / people.length)
        if (!n) return
        if (who === from && from) {
          // Keeps their own share.
          return
        }
        const last = q.get<{ id: number }>(`SELECT id FROM cold_calls WHERE ${base} ORDER BY id LIMIT 1 OFFSET ${n - 1}`, list.id)
        if (last) set(who, `${base} AND id <= ?`, list.id, last.id)
      })
    })
    for (const [who, n] of given) if (n) notify(who, `${n.toLocaleString('en-US')} ${n === 1 ? 'number' : 'numbers'} to call`, `${list.name}. Call each one and report back on it.`, `/cold-calling?listId=${list.id}`, 'task', `calling-assign:${list.id}:${who}:${now}`)
    logAudit(reqCtx(req), 'calling_lists', Number(list.id), 'assign', { from: from ?? 'unassigned', given: Object.fromEntries(given), changed }, String(list.name))
    return { ok: true, changed, given: [...given].map(([id, n]) => ({ id, name: allowed.get(id), numbers: n })), list: withCounts(Number(list.id)) }
  })

  app.patch('/api/v1/calling-lists/:id', async (req) => {
    manager(req)
    const list = listRow(req)
    const b = body<{ name?: string; notes?: string }>(req)
    const name = b.name === undefined ? String(list.name) : String(b.name).trim().slice(0, 120)
    if (!name) throw bad('Give the list a name')
    q.run(`UPDATE calling_lists SET name = ?, notes = ?, updated_at = ? WHERE id = ?`, name, b.notes === undefined ? list.notes : String(b.notes).slice(0, 1000), nowIso(), list.id)
    if (name !== list.name) q.run(`UPDATE cold_calls SET list_name = ? WHERE list_id = ?`, name, list.id)
    return { ok: true, list: withCounts(Number(list.id)) }
  })

  // Reads the file again, with the columns chosen by hand. Only while nobody has reported on the list.
  app.post('/api/v1/calling-lists/:id/reimport', async (req) => {
    manager(req)
    const list = listRow(req)
    if (list.status === 'importing' || list.status === 'queued') throw new HttpError(409, 'This list is being read now')
    if (q.get(`SELECT 1 AS x FROM cold_calls WHERE list_id = ? AND (status <> 'new' OR last_report_at IS NOT NULL) LIMIT 1`, list.id)) throw new HttpError(409, 'Calls have been reported on this list, so its columns can no longer change')
    const raw = body<{ mapping?: Record<string, unknown> }>(req).mapping
    const width = json<string[]>(list.columns_json, []).length
    let mapping: Record<string, unknown> = {}
    if (raw) {
      for (const f of ['phone', 'name', 'email', 'company', 'nationality', 'salary', 'interest', 'loan', 'remarks']) {
        const cols = Array.isArray(raw[f]) ? (raw[f] as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < width) : []
        if (cols.length) mapping[f] = cols
      }
      if (!mapping.phone) throw bad('Choose the column with the phone numbers')
      mapping = { ...mapping, byHand: true }
    }
    q.run(`UPDATE calling_lists SET status = 'queued', progress = 'Waiting to be read', error = '', attempts = 0, mapping_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(mapping), nowIso(), list.id)
    void startJob('calling_lists', Number(list.id))
    return { ok: true, list: withCounts(Number(list.id)) }
  })

  app.delete('/api/v1/calling-lists/:id', async (req) => {
    const actor = manager(req)
    const list = listRow(req)
    if (list.status === 'importing') throw new HttpError(409, 'Wait until the list has been read, then remove it')
    const now = nowIso()
    tx(() => {
      q.run(`UPDATE calling_lists SET deleted_at = ?, updated_at = ? WHERE id = ?`, now, now, list.id)
      q.run(`UPDATE cold_calls SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE list_id = ? AND deleted_at IS NULL AND status <> 'converted'`, now, actor.id, now, list.id)
      q.run(`DELETE FROM calling_list_rejects WHERE list_id = ?`, list.id)
    })
    await removeStored(String(list.stored_name)).catch(() => {})
    logAudit(reqCtx(req), 'calling_lists', Number(list.id), 'delete', {}, String(list.name))
    return { ok: true }
  })

  // Everything on the list as CSV: the file's own columns, then who has it and what was reported. Sent as it is read.
  app.get('/api/v1/calling-lists/:id/export.csv', async (req, reply) => {
    manager(req)
    const list = listRow(req)
    const { where, args } = rowFilter(Number(list.id), req.query as Record<string, unknown>)
    const columns = json<string[]>(list.columns_json, [])
    logAudit(reqCtx(req), 'calling_lists', Number(list.id), 'export', {}, String(list.name))
    const line = (cells: unknown[]) => `${cells.map(csvEscape).join(',')}\r\n`
    async function* rows() {
      yield `\ufeff${line(['Row', 'Number called', ...columns, 'Assigned to', 'Result', 'Times called', 'Last reported', 'Call back at', 'Remarks', 'Lead ref'])}`
      let after = 0
      for (;;) {
        const part = q.all<Record<string, any>>(`SELECT c.*, u.name AS assigned_name FROM cold_calls c LEFT JOIN users u ON u.id = c.assigned_to WHERE ${where} AND c.id > ? ORDER BY c.id LIMIT 1000`, ...args, after)
        if (!part.length) return
        after = Number(part[part.length - 1]!.id)
        yield part.map((r) => {
          const src = json<string[]>(r.source_json, [])
          return line([r.row_no, r.phone, ...columns.map((_, i) => src[i] ?? ''), r.assigned_name ?? '', OUTCOME_LABEL[String(r.status)] ?? r.status, r.attempt_count ?? 0, r.last_report_at ?? '', r.callback_at ?? '', r.particular_remarks ?? '', r.permanent_ref ?? ''])
        }).join('')
        await breathe()
      }
    }
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', csvName(String(list.name))).header('cache-control', 'private, no-store')
    return reply.send(Readable.from(rows(), { objectMode: false }))
  })

  app.get('/api/v1/calling-lists/:id/rejects.csv', async (req, reply) => {
    manager(req)
    const list = listRow(req)
    const columns = json<string[]>(list.columns_json, [])
    async function* rows() {
      yield `\ufeff${['Row', 'Why it was left out', ...columns].map(csvEscape).join(',')}\r\n`
      let after = 0
      for (;;) {
        const part = q.all<Record<string, any>>(`SELECT * FROM calling_list_rejects WHERE list_id = ? AND id > ? ORDER BY id LIMIT 1000`, list.id, after)
        if (!part.length) return
        after = Number(part[part.length - 1]!.id)
        yield part.map((r) => {
          const src = json<string[]>(r.source_json, [])
          return `${[r.row_no, r.reason, ...columns.map((_, i) => src[i] ?? '')].map(csvEscape).join(',')}\r\n`
        }).join('')
        await breathe()
      }
    }
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', csvName(`${list.name} - left out`)).header('cache-control', 'private, no-store')
    return reply.send(Readable.from(rows(), { objectMode: false }))
  })
}
