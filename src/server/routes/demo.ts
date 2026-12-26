// The demo account (see demo/account.ts).
//   /api/demo/*         inside the demo: who one can be, the guide, start again
//   /api/demo-account   in the real system, for Owners only: switch it on or off and choose its password
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { DEMO_AREAS, DEMO_SCENARIOS } from '../../shared/demo-guide'
import { config } from '../config'
import { isDemoWorkspace, q } from '../db'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { bad, forbidden, HttpError, safeJson } from '../util'
import { extractProxyClientIp } from '../app'
import { DEMO_REFS } from '../demo/fill'
import { setSessionCookie, tokenForClient } from './auth'
import { body, logAudit, reqCtx } from './helpers'

function demoOnly(req: FastifyRequest): void {
  if (!req.isDemoSession || !isDemoWorkspace()) throw forbidden('This is only for the demo account')
}

function ownerOnly(req: FastifyRequest): void {
  if (isDemoWorkspace()) throw forbidden('The demo account is set up in the real system, by an Owner')
  if (!req.user?.isOwner || req.isApiKey) throw forbidden('Only an Owner can set up the demo account')
}

/** `{case.hero}` in a link becomes the number that record has today. */
function fillLinks(link: string | undefined, refs: Record<string, number | string>): string | undefined {
  if (!link) return undefined
  let missing = false
  const out = link.replace(/\{([\w.-]+)\}/g, (_m, k: string) => {
    if (!refs[k]) missing = true
    return String(refs[k] ?? '')
  })
  // A record someone deleted in the demo: open the list it was in.
  return missing ? out.slice(0, out.lastIndexOf('/')) || '/' : out
}

export const demoRoutes: FastifyPluginAsync = async app => {
  const demo = app.demo

  app.get('/api/demo/guide', async req => {
    demoOnly(req)
    const refs = safeJson<Record<string, number | string>>(q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, DEMO_REFS)?.value, {})
    const people = demo.people()
    return {
      ok: true,
      me: people.find(p => Number(p.id) === Number(req.user!.id))?.seat ?? null,
      people,
      areas: DEMO_AREAS,
      scenarios: DEMO_SCENARIOS.map(s => ({ ...s, web: fillLinks(s.web, refs), os: fillLinks(s.os, refs), inside: fillLinks(s.inside, refs) })),
    }
  })

  app.post('/api/demo/become', async (req, reply) => {
    demoOnly(req)
    const seat = String(body<{ seat?: string }>(req).seat ?? '').trim()
    if (!seat) throw bad('Choose a person')
    const db = demo.current()
    if (!db) throw new HttpError(503, 'The demo is being prepared. Try again in a few seconds.')
    const { token, expires, user } = demo.signIn(db, seat, extractProxyClientIp(req) ?? undefined, String(req.headers['user-agent'] ?? ''))
    setSessionCookie(reply, token)
    return { ok: true, ...tokenForClient(req, token), expiresAt: expires.toISOString(), user }
  })

  app.post('/api/demo/start-again', async (req, reply) => {
    demoOnly(req)
    const rl = checkDbRateLimit('demo:start-again', 6, 300)
    if (!rl.allowed) return reply.code(429).send({ error: 'The demo has just started again. Wait a few minutes.' })
    await demo.startAgain()
    return { ok: true }
  })

  app.get('/api/demo-account', async req => {
    ownerOnly(req)
    return { ok: true, ...demo.status(), signInAt: config.publicUrl }
  })

  app.put('/api/demo-account', async req => {
    ownerOnly(req)
    const b = body<{ on?: boolean; password?: string }>(req)
    const before = demo.status()
    const after = demo.save({ on: b.on === true, password: b.password ? String(b.password) : undefined }, req.user!.name)
    logAudit(reqCtx(req), 'users', req.user!.id, 'demo_account', { on: after.on, was: before.on, newPassword: !!b.password }, config.demo.email)
    return { ok: true, ...after, signInAt: config.publicUrl }
  })

  app.post('/api/demo-account/start-again', async req => {
    ownerOnly(req)
    if (!demo.status().on) throw bad('The demo account is off')
    await demo.startAgain()
    return { ok: true }
  })
}
