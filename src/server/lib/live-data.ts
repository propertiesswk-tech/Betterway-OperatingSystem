import type { FastifyInstance } from 'fastify'

import { areasForEntity, areasForPath } from '../../shared/live-areas'
import { isDemoWorkspace } from '../db'
import { nowIso } from '../util'
import { pgPubSub } from './pg-pubsub'

/**
 * Real-time sync between the OS and the phone apps: after any saved change, every open OS page and app gets an
 * `event: data` ping naming the areas that changed (see src/shared/live-areas.ts). The ping carries no record data:
 * each screen refetches with its own session, so access rules are unchanged.
 * Pings come from two places: successful write requests, and the change history (`audit`), which also covers
 * changes made by background jobs and changes one save makes to other record types.
 */

/** Areas a write to `path` changes, comma-separated, or null when no screen needs a refresh. */
export function liveDataArea(path: string): string | null {
  return areasForPath(path).join(',') || null
}

export const liveDataChannel = (): string => `data:${isDemoWorkspace() ? 'demo' : 'prod'}`

/** Batches pings for a moment so a burst of writes (a form saving several records) is one refresh. */
const BATCH_MS = 700

// Keyed by channel: the demo/live scope belongs to the request, so it is read when queued, not in the timer.
const pending = new Map<string, Set<string>>()
let timer: ReturnType<typeof setTimeout> | null = null
let running = 0

function queue(areas: readonly string[]): void {
  // Scripts and seeds that change records without a running server have nobody to tell.
  if (!running || !areas.length) return
  const channel = liveDataChannel()
  const set = pending.get(channel) ?? new Set<string>()
  for (const a of areas) set.add(a)
  pending.set(channel, set)
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    for (const [ch, list] of pending) void pgPubSub.publish(ch, { areas: [...list].join(','), at: nowIso() })
    pending.clear()
  }, BATCH_MS)
  timer.unref?.()
}

/** Called by the change history for every recorded action; reads and sign-ins send nothing. */
export function pingEntityChange(entity: string, action: string): void {
  if (/^(login|logout|view|read|open|export|print|download|reveal|impersonat)/i.test(action)) return
  queue(areasForEntity(entity))
}

export function registerLiveDataPings(app: FastifyInstance): void {
  running++
  // onSend still runs inside the request's workspace (live or demo); onResponse fires after it has gone.
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return payload
    if (reply.statusCode < 400) queue(areasForPath(req.url))
    return payload
  })
  // A ping still waiting when the server shuts down is dropped: publishing after the bus has closed would open new
  // database connections and keep a stopping process (or a finished test) alive.
  app.addHook('onClose', async () => {
    running--
    if (running > 0) return
    if (timer) clearTimeout(timer)
    timer = null
    pending.clear()
  })
}
