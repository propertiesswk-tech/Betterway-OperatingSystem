import type { FastifyPluginAsync } from 'fastify'
import { q } from '../db'
import { liveScope, notify } from '../notify'
import { pgPubSub } from '../lib/pg-pubsub'
import { bad, forbidden, nowIso } from '../util'
import { body, idOf } from './helpers'

export const chatRoutes: FastifyPluginAsync = async app => {
  app.get('/api/chat/threads', async req => {
    const user = req.user!
    const threads = q.all(
      `SELECT t.*, m.last_read_id, m.pinned, m.muted, m.archived
       FROM chat_threads t
       INNER JOIN chat_members m ON m.thread_id = t.id AND m.user_id = ?
       ORDER BY t.id DESC LIMIT 200`,
      user.id,
    )
    return { ok: true, threads }
  })

  app.post('/api/chat/threads', async (req, reply) => {
    const user = req.user!
    const b = body<{ title?: string; kind?: string; description?: string; memberIds?: number[] }>(req)
    const kind = b.kind === 'dm' ? 'dm' : b.kind === 'channel' ? 'channel' : 'group'
    const now = nowIso()
    const tid = q.insert(
      `INSERT INTO chat_threads(title, kind, description, created_by, created_at) VALUES (?, ?, ?, ?, ?)`,
      String(b.title ?? (kind === 'dm' ? 'Direct Chat' : 'Mortgage Team Channel')).slice(0, 140),
      kind,
      String(b.description ?? '').slice(0, 500),
      user.id,
      now,
    )
    const members = new Set<number>([user.id, ...(Array.isArray(b.memberIds) ? b.memberIds.map(Number).filter(n => n > 0) : [])])
    for (const uid of members) {
      q.run(
        `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        tid,
        uid,
        uid === user.id ? 'owner' : 'member',
        now,
      )
    }
    reply.code(201)
    return { ok: true, thread: q.get(`SELECT * FROM chat_threads WHERE id = ?`, tid) }
  })

  app.get('/api/chat/threads/:id/messages', async req => {
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, req.user!.id)
    if (!isMember && !req.user!.isOwner) throw forbidden('Not a member of this thread')
    const limit = Math.min(200, Math.max(20, Number((req.query as any)?.limit || 80)))
    const messages = q.all(
      `SELECT m.*, u.name AS sender_name FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.thread_id = ? AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT ?`,
      threadId,
      limit,
    ).reverse()
    return { ok: true, messages }
  })

  app.post('/api/chat/threads/:id/messages', async (req, reply) => {
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, req.user!.id)
    if (!isMember) throw forbidden('Not a member of this thread')
    const b = body<{ body?: string; kind?: string; reply_to_id?: number }>(req)
    const text = String(b.body ?? '').trim()
    if (!text) throw bad('Message text is required')
    const now = nowIso()
    const mid = q.insert(
      `INSERT INTO chat_messages(thread_id, user_id, kind, body, reply_to_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      threadId,
      req.user!.id,
      b.kind || 'text',
      text.slice(0, 4000),
      b.reply_to_id ? Number(b.reply_to_id) : null,
      now,
    )
    const payload = { type: 'message', threadId, messageId: mid, userId: req.user!.id, senderName: req.user!.name, body: text, createdAt: now }
    const members = q.all<{ user_id: number }>(`SELECT user_id FROM chat_members WHERE thread_id = ?`, threadId)
    for (const m of members) {
      void pgPubSub.publish(`chat:${liveScope()}:${m.user_id}`, payload)
      if (m.user_id !== req.user!.id) {
        notify(m.user_id, `Message from ${req.user!.name}`, text.slice(0, 120), `/chat/${threadId}`, 'chat', `chat:${mid}:${m.user_id}`)
      }
    }
    reply.code(201)
    return { ok: true, id: mid, message: payload }
  })

  app.post('/api/chat/messages/:id/react', async req => {
    const messageId = idOf((req.params as { id: string }).id)
    const emoji = String(body<{ emoji?: string }>(req).emoji ?? '👍').slice(0, 12)
    q.run(
      `INSERT INTO chat_reactions(message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji`,
      messageId,
      req.user!.id,
      emoji,
      nowIso(),
    )
    return { ok: true }
  })

  app.get('/api/chat/stream', async (req, reply) => {
    const user = req.user!
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId: user.id, at: nowIso() })}\n\n`)
    const unsub = pgPubSub.subscribe(`chat:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: chat\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 55_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsub()
    })
  })

  app.get('/api/notifications', async req => {
    const items = q.all(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 120`,
      req.user!.id,
    )
    return { ok: true, notifications: items }
  })

  app.post('/api/notifications/read-all', async req => {
    q.run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, nowIso(), req.user!.id)
    return { ok: true }
  })

  app.post('/api/notifications/:id/read', async req => {
    const id = idOf((req.params as { id: string }).id)
    q.run(`UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?`, nowIso(), id, req.user!.id)
    return { ok: true }
  })

  app.get('/api/notifications/stream', async (req, reply) => {
    const user = req.user!
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId: user.id })}\n\n`)
    const unsub = pgPubSub.subscribe(`notify:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: notification\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 55_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsub()
    })
  })
}
