import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { latestDbEiborSnapshot } from '../domain/live-rates-db'
import { getDefaultLiveRatesSnapshot } from '../../shared/mortgage/live-rates'
import { bad, forbidden, nowIso, safeJson, todayStr } from '../util'
import { alertStickyNote, alertTaskAssigned, alertTaskStatus, assertCanChangeTask } from '../domain/task-alerts'
import { taskDetails } from '../domain/task-details'
import { assertCanAssignTask } from '../domain/task-hierarchy'
import { body, idOf } from './helpers'
import { importLegacyOfficePapers, NOTE_OPEN_SQL } from './office-records'

export const homeBoardRoutes: FastifyPluginAsync = async app => {
  app.get('/api/home/board', async req => {
    const user = req.user!
    const today = todayStr()
    const tasks = q.all(
      `SELECT * FROM tasks WHERE deleted_at IS NULL AND (assignee_id = ? OR created_by = ?) ORDER BY COALESCE(due_date, '9999-12-31') ASC, id DESC LIMIT 100`,
      user.id,
      user.id,
    )
    importLegacyOfficePapers()
    const notes = q.all(
      `SELECT * FROM sticky_notes WHERE deleted_at IS NULL AND ${NOTE_OPEN_SQL} AND (owner_id = ? OR for_user_id = ? OR broadcast = 1) ORDER BY pinned DESC, id DESC LIMIT 80`,
      user.id,
      user.id,
    )
    const unreadNotifications = q.val<number>(`SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL`, user.id) ?? 0
    const recentLogins = q.all(
      `SELECT id, ref_id, created_by_name, pipeline_stage, created_date_dubai FROM case_logins WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 8`,
    )
    const snap = latestDbEiborSnapshot(getDefaultLiveRatesSnapshot())

    return {
      ok: true,
      today,
      tasks,
      notes,
      unreadNotifications,
      recentLogins,
      eibor: snap.eibor,
    }
  })

  app.get('/api/home/tasks', async req => {
    const user = req.user!
    const rows = q.all(
      `SELECT * FROM tasks WHERE deleted_at IS NULL AND (assignee_id = ? OR created_by = ?) ORDER BY id DESC LIMIT 1000`,
      user.id,
      user.id,
    )
    const about = taskDetails(rows)
    return { ok: true, tasks: rows.map(t => ({ ...t, details: about.get(Number(t.id)) })) }
  })

  app.post('/api/home/tasks', async (req, reply) => {
    const user = req.user!
    const b = body<{ title?: string; priority?: string; due_date?: string; assignee_id?: number; link_entity?: string; link_id?: number }>(req)
    if (b.link_entity === 'case_groups') throw bad('Give the follow-up inside the group')
    const title = String(b.title ?? '').trim()
    if (!title) throw bad('Task title is required')
    assertCanAssignTask(user, b.assignee_id ? Number(b.assignee_id) : user.id)
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO tasks(title, status, priority, due_date, assignee_id, link_entity, link_id, created_by, created_at, updated_at)
       VALUES (?, 'Todo', ?, ?, ?, ?, ?, ?, ?, ?)`,
      title.slice(0, 200),
      b.priority || 'Normal',
      b.due_date || todayStr(),
      b.assignee_id ? Number(b.assignee_id) : user.id,
      b.link_entity || null,
      b.link_id ? Number(b.link_id) : null,
      user.id,
      now,
      now,
    )
    const task = q.get<Record<string, any>>(`SELECT * FROM tasks WHERE id = ?`, id)
    if (task) alertTaskAssigned(task, user)
    reply.code(201)
    return { ok: true, task }
  })

  app.patch('/api/home/tasks/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const before = assertCanChangeTask(id, req.user!)
    const b = body<{ status?: string; priority?: string; title?: string; due_date?: string }>(req)
    q.run(
      `UPDATE tasks
       SET status = COALESCE(?, status),
           priority = COALESCE(?, priority),
           title = COALESCE(?, title),
           due_date = COALESCE(?, due_date),
           updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      b.status ?? null,
      b.priority ?? null,
      b.title ?? null,
      b.due_date ?? null,
      nowIso(),
      id,
    )
    const task = q.get<Record<string, any>>(`SELECT * FROM tasks WHERE id = ?`, id)
    if (task) alertTaskStatus(task, before.status, req.user!)
    return { ok: true, task }
  })

  app.post('/api/home/tasks/:id/followups', async (req, reply) => {
    const taskId = idOf((req.params as { id: string }).id)
    assertCanChangeTask(taskId, req.user!)
    const b = body<{ note?: string; channel?: string; outcome?: string; next_action?: string; next_followup_date?: string }>(req)
    const note = String(b.note ?? '').trim()
    if (!note) throw bad('Follow-up note is required')
    const fid = q.insert(
      `INSERT INTO task_followups(task_id, author_id, author_name, channel, outcome, note, next_action, next_followup_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      taskId,
      req.user!.id,
      req.user!.name,
      b.channel || 'Call',
      b.outcome || 'Reached — Moving Forward',
      note.slice(0, 2000),
      b.next_action || null,
      b.next_followup_date || null,
      nowIso(),
    )
    reply.code(201)
    return { ok: true, id: fid }
  })

  app.get('/api/home/notes', async req => {
    const user = req.user!
    importLegacyOfficePapers()
    const rows = q.all(
      `SELECT * FROM sticky_notes WHERE deleted_at IS NULL AND ${NOTE_OPEN_SQL} AND (owner_id = ? OR for_user_id = ? OR broadcast = 1) ORDER BY pinned DESC, id DESC LIMIT 100`,
      user.id,
      user.id,
    )
    return { ok: true, notes: rows.map(r => ({ ...r, done_by: safeJson(r.done_by, []) })) }
  })

  app.post('/api/home/notes', async (req, reply) => {
    const user = req.user!
    const b = body<{ title?: string; body?: string; color?: string; pinned?: boolean; broadcast?: boolean; for_user_id?: number }>(req)
    if (!String(b.title || b.body || '').trim()) throw bad('Note title or text is required')
    const now = nowIso()
    const id = q.insert(
      `INSERT INTO sticky_notes(owner_id, owner_name, for_user_id, broadcast, title, body, color, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      user.id,
      user.name,
      b.for_user_id ? Number(b.for_user_id) : null,
      b.broadcast && user.isOwner ? 1 : 0,
      String(b.title ?? '').slice(0, 120),
      String(b.body ?? '').slice(0, 2000),
      b.color || 'yellow',
      b.pinned ? 1 : 0,
      now,
      now,
    )
    const note = q.get<Record<string, any>>(`SELECT * FROM sticky_notes WHERE id = ?`, id)
    if (note) alertStickyNote(note, user)
    reply.code(201)
    return { ok: true, note }
  })

  app.patch('/api/home/notes/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const cur = q.get<{ owner_id: number }>(`SELECT owner_id FROM sticky_notes WHERE id = ? AND deleted_at IS NULL`, id)
    if (!cur) throw bad('Note not found')
    if (Number(cur.owner_id) !== Number(req.user!.id) && !req.user!.isOwner) throw forbidden('You can only edit your own sticky note')
    const b = body<{ title?: string; body?: string; color?: string; pinned?: boolean }>(req)
    q.run(
      `UPDATE sticky_notes SET title = COALESCE(?, title), body = COALESCE(?, body), color = COALESCE(?, color), pinned = COALESCE(?, pinned), updated_at = ? WHERE id = ?`,
      b.title ?? null,
      b.body ?? null,
      b.color ?? null,
      b.pinned === undefined ? null : b.pinned ? 1 : 0,
      nowIso(),
      id,
    )
    return { ok: true, note: q.get(`SELECT * FROM sticky_notes WHERE id = ?`, id) }
  })

  app.delete('/api/home/notes/:id', async req => {
    const id = idOf((req.params as { id: string }).id)
    const cur = q.get<{ owner_id: number }>(`SELECT owner_id FROM sticky_notes WHERE id = ? AND deleted_at IS NULL`, id)
    if (!cur) throw bad('Note not found')
    if (Number(cur.owner_id) !== Number(req.user!.id) && !req.user!.isOwner) throw forbidden('You can only delete your own sticky note')
    q.run(`UPDATE sticky_notes SET deleted_at = ?, updated_at = ? WHERE id = ?`, nowIso(), nowIso(), id)
    return { ok: true }
  })
}
