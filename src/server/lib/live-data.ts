import type { FastifyInstance } from 'fastify'

import { liveScope } from '../notify'
import { nowIso } from '../util'
import { pgPubSub } from './pg-pubsub'

/**
 * Real-time refresh for the phone apps: after a successful change to the records staff watch on Home
 * (tasks, enquiries, cases, day work and plans, attendance, office notes, approvals, record files), every open live
 * stream gets an `event: data` ping naming the areas that changed. The ping carries no record data:
 * each app refetches with its own session, so access rules are unchanged.
 */
const AREAS: [RegExp, string][] = [
  [/^\/api\/(v1\/tasks|home\/tasks|e\/tasks)(\/|$)/, 'tasks'],
  [/^\/api\/(e\/leads|v1\/follow-ups|v1\/intake\/leads|pipeline\/leads|crm-vault\/leads)(\/|$)/, 'leads'],
  [/^\/api\/(v1\/case-logins|e\/case_logins|e\/mortgage_cases|v1\/pipeline|pipeline\/cases)(\/|$)/, 'cases'],
  [/^\/api\/(v1\/daily-work|v1\/day-plan|v1\/day-log|owner-suite\/next-day-plan)(\/|$)/, 'day'],
  [/^\/api\/(v1\/attendance|e\/attendance)(\/|$)/, 'attendance'],
  [/^\/api\/(v1\/office|home\/notes)(\/|$)/, 'office'],
  [/^\/api\/(seal-approvals|decisions|owner-suite\/decisions|e\/approvals)(\/|$)/, 'approvals'],
  [/^\/api\/v1\/files(\/|$)/, 'files'],
  [/^\/api\/hr-desk(\/|$)/, 'hr'],
]

/** Areas a write to `path` changes, or null when phones need no refresh. */
export function liveDataArea(path: string): string | null {
  const clean = path.split('?')[0] ?? ''
  return AREAS.find(([re]) => re.test(clean))?.[1] ?? null
}

export const liveDataChannel = (): string => `data:${liveScope()}`

/** Batches pings for a moment so a burst of writes (a form saving several records) is one refresh. */
const BATCH_MS = 700

export function registerLiveDataPings(app: FastifyInstance): void {
  // Keyed by channel: the demo/live scope belongs to the request, so it is read here, not in the timer.
  const pending = new Map<string, Set<string>>()
  let timer: ReturnType<typeof setTimeout> | null = null
  // onSend still runs inside the request's workspace (live or demo); onResponse fires after it has gone.
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return payload
    if (reply.statusCode >= 400) return payload
    const area = liveDataArea(req.url)
    if (!area) return payload
    const channel = liveDataChannel()
    const set = pending.get(channel) ?? new Set<string>()
    set.add(area)
    pending.set(channel, set)
    if (timer) return payload
    timer = setTimeout(() => {
      timer = null
      for (const [ch, areas] of pending) void pgPubSub.publish(ch, { areas: [...areas].join(','), at: nowIso() })
      pending.clear()
    }, BATCH_MS)
    timer.unref?.()
    return payload
  })
  // A ping still waiting when the server shuts down is dropped: publishing after the bus has closed would open new
  // database connections and keep a stopping process (or a finished test) alive.
  app.addHook('onClose', async () => {
    if (timer) clearTimeout(timer)
    timer = null
    pending.clear()
  })
}
