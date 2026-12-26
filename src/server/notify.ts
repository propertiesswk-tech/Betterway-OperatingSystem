import { EventEmitter } from 'node:events'
import { q, isDemoWorkspace } from './db'
import { nowIso } from './util'
import { loadUser } from './auth'
import { can } from './engine'
import { pgPubSub } from './lib/pg-pubsub'
import { isOwnerBwUser } from '../shared/bw-staff-access'

export const liveBus = new EventEmitter()
liveBus.setMaxListeners(0)
export const liveScope = (): 'demo' | 'prod' => (isDemoWorkspace() ? 'demo' : 'prod')

export interface NotifyOptions {
  skipPush?: boolean
  pushTag?: string
}

type PushHook = (
  userId: number,
  payload: { title: string; body: string; url: string; tag: string; liveKey: string; channel: string },
) => Promise<void> | void

let pushHook: PushHook | null = null
export function registerNotificationPushHook(fn: PushHook | null): void {
  pushHook = fn
}

export function notify(
  userId: number | null | undefined,
  title: string,
  body = '',
  link = '',
  kind = 'info',
  dedupe?: string,
  opts?: NotifyOptions,
) {
  if (!userId) return
  try {
    const r = q.run(
      `INSERT INTO notifications(user_id, kind, title, body, link, created_at, dedupe_key)
       VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
      userId,
      kind,
      title,
      body,
      link,
      nowIso(),
      dedupe ?? null,
    )
    if ((r as any)?.changes !== 0) {
      const row = q.get<{ id: number; kind: string; title: string; body: string; link: string; created_at: string }>(
        `SELECT id, kind, title, body, link, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
        userId,
      )
      if (row) {
        const scope = liveScope()
        liveBus.emit(`u:${scope}:${userId}`, row)
        liveBus.emit(`notify:${scope}:${userId}`, row)
        void pgPubSub.publish(`u:${scope}:${userId}`, row)
        void pgPubSub.publish(`notify:${scope}:${userId}`, row)
        if (!opts?.skipPush && pushHook) {
          void pushHook(userId, {
            title,
            body,
            url: link || '/home',
            tag: opts?.pushTag || `bw-ops-${row.id}`,
            liveKey: `ops:${row.id}`,
            channel: kind === 'sos' || kind === 'call' ? 'bw_calls_sos' : 'bw_ops_alerts',
          })
        }
      }
    }
  } catch {
    /* never fail business logic for a notification */
  }
}

export function notifyByEmail(
  email: string,
  title: string,
  body = '',
  link = '',
  kind = 'info',
  dedupe?: string,
  opts?: NotifyOptions,
) {
  try {
    const id = q.val<number>(
      `SELECT id FROM users WHERE lower(email) = ? AND active = 1 AND deleted_at IS NULL LIMIT 1`,
      email.trim().toLowerCase(),
    )
    if (id) notify(id, title, body, link, kind, dedupe ? `${dedupe}:${id}` : undefined, opts)
  } catch {
    /* ignore */
  }
}

export function notifyRole(permModule: string, title: string, body = '', link = '', kind = 'approval', dedupe?: string) {
  try {
    const users = q.all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)
    for (const u of users) {
      const loaded = loadUser(u.id)
      if (loaded && can(loaded, permModule, 'approve')) {
        notify(loaded.id, title, body, link, kind, dedupe ? `${dedupe}:${loaded.id}` : undefined)
      }
    }
  } catch {
    /* ignore */
  }
}

export function ownerUserIds(): number[] {
  return q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL`)
    .filter(u => {
      const loaded = loadUser(u.id)
      return !!loaded && isOwnerBwUser(loaded)
    })
    .map(u => Number(u.id))
}

export function notifyOwners(title: string, body = '', link = '', kind = 'audit', dedupe?: string, opts?: NotifyOptions) {
  try {
    for (const id of ownerUserIds()) notify(id, title, body, link, kind, dedupe ? `${dedupe}:${id}` : undefined, opts)
  } catch {
    /* ignore */
  }
}

export function notifyLeadership(title: string, body = '', link = '', kind = 'audit', dedupe?: string, opts?: NotifyOptions) {
  try {
    const users = q.all<{ id: number }>(
      `SELECT u.id
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL
         AND (
           r.name IN ('OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER')
           OR lower(u.email) IN (
             'warda@betterwaymortgages.ae',
             'shabib@betterwaymortgages.ae',
             'admin@betterwaymortgages.ae',
             'operations@betterwaymortgages.ae',
             'manager@betterwaymortgages.ae'
           )
         )`,
    )
    for (const u of users) {
      notify(u.id, title, body, link, kind, dedupe ? `${dedupe}:${u.id}` : undefined, opts)
    }
  } catch {
    /* ignore */
  }
}
