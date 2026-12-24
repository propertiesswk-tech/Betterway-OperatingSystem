import type { FastifyRequest } from 'fastify'
import { q } from '../db'
import { config } from '../config'
import { ENTITIES } from '../../shared/entities'
import { audit, can, getDef, type Ctx, type Filter, type ListParams } from '../engine'
import type { Action } from '../../shared/types'
import { bad, forbidden, HttpError, nowIso } from '../util'

export function reqCtx(req: FastifyRequest): Ctx {
  return req.ctx ?? { user: req.user ?? null }
}

export function logAudit(
  ctx: Ctx,
  entityName: string,
  recordId: number,
  action: string,
  details: unknown = {},
  label = '',
): void {
  if (entityName in ENTITIES) {
    audit(ctx, getDef(entityName), recordId, action, details, label)
    return
  }
  q.run(
    `INSERT INTO audit_log(at, user_id, user_name, entity, record_id, record_label, action, changes, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    nowIso(),
    ctx.user?.id ?? null,
    ctx.user?.name ?? 'System',
    entityName,
    recordId,
    label,
    action,
    JSON.stringify(details ?? {}),
    ctx.ip ?? null,
  )
}

export function need(req: FastifyRequest, module: string, action: Action = 'view', opts: { portal?: boolean } = {}) {
  if (req.user?.party_id && !opts.portal) throw forbidden('This area is for company staff')
  if (!can(req.user, module, action)) throw forbidden(`You do not have ${action} access to ${module}`)
}

export function idOf(v: unknown): number {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw bad('Invalid id')
  return n
}

export function parseListParams(query: Record<string, any>): ListParams {
  let filters: Filter[] = []
  if (query.filters) {
    try {
      const f = JSON.parse(String(query.filters))
      if (Array.isArray(f)) filters = f.filter(x => x && typeof x.field === 'string')
    } catch {
      throw bad('Invalid filters')
    }
  }
  return {
    q: query.q ? String(query.q) : undefined,
    page: query.page ? Number(query.page) : undefined,
    // Many pages ask for `limit`.
    pageSize: Number(query.pageSize || query.limit) || undefined,
    sort: query.sort ? String(query.sort) : undefined,
    dir: query.dir ? String(query.dir) : undefined,
    filters,
    ids: query.ids
      ? String(query.ids)
          .split(',')
          .map(Number)
          .filter(n => Number.isInteger(n) && n > 0)
      : undefined,
  }
}

export const body = <T = Record<string, any>>(req: FastifyRequest): T => (req.body ?? {}) as T

const SIMPLE_EMAIL_RE = /^[^\s@<>()[\]\\,;:"\r\n]+@[^\s@<>()[\]\\,;:"\r\n]+\.[^\s@<>()[\]\\,;:"\r\n]{2,}$/

export function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const s = raw.trim()
  if (!s || /[\r\n\0]/.test(s)) return false
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function assertSafeHttpUrl(raw: unknown, label = 'URL'): string {
  const s = String(raw ?? '').trim()
  if (!isSafeHttpUrl(s)) throw bad(`${label} must be a valid http:// or https:// URL`)
  return s
}

export function assertNoHeaderInjection(raw: unknown, label = 'Field'): string {
  const s = String(raw ?? '').trim()
  if (/[\r\n\0]/.test(s)) throw bad(`${label} contains invalid line-break characters`)
  return s
}

export function validateEmailRecipients(raw: unknown, maxCount = 10, label = 'Recipients'): string {
  const clean = assertNoHeaderInjection(raw, label)
  const list = clean
    .split(/[;,]/)
    .map(x => x.trim())
    .filter(Boolean)
  if (!list.length) throw bad(`${label}: enter at least one valid email address`)
  if (list.length > maxCount) throw bad(`${label}: maximum ${maxCount} recipients allowed per request`)
  for (const addr of list) {
    if (addr.length > 160 || !SIMPLE_EMAIL_RE.test(addr)) {
      throw bad(`${label}: invalid email address "${addr.slice(0, 80)}"`)
    }
  }
  return [...new Set(list)].join(', ')
}

export function safePublicBaseUrl(): string {
  const configured = String(config.baseUrl || '').trim().replace(/\/+$/, '')
  if (configured) return configured
  if (!config.isProd) return `http://127.0.0.1:${config.port}`
  throw new HttpError(503, 'Links cannot be created yet: the PUBLIC_URL setting is missing')
}

export function escapeLike(raw: string): string {
  return String(raw ?? '').replace(/[\\%_]/g, c => '\\' + c)
}

export function assertCookieCsrfIfBrowser(req: FastifyRequest): void {
  const hasCookieAuth = Boolean((req as any).cookies?.bw_sid)
  if (hasCookieAuth && !(req as any).isApiKey) {
    const clientHdr = String(req.headers['x-bw-client'] ?? '').trim().toLowerCase()
    if (clientHdr !== 'web' && clientHdr !== 'mobile' && clientHdr !== 'native') {
      throw new HttpError(403, 'This request was not accepted. Reload the page and try again.')
    }
  }
}
