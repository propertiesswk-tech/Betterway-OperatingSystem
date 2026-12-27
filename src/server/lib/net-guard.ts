import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { Readable } from 'node:stream'
import { config } from '../config'
import { isDemoWorkspace } from '../db'
import { bad } from '../util'

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
])

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let out = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n < 0 || n > 255) return null
    out = ((out << 8) | n) >>> 0
  }
  return out
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip)
  if (n === null) return true
  const a = (n >>> 24) & 0xff
  const b = (n >>> 16) & 0xff
  const c = (n >>> 8) & 0xff
  if (a === 0) return true
  if (a === 10) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 192 && b === 88 && c === 99) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

function expandIpv6(raw: string): number[] | null {
  let s = raw.trim().toLowerCase()
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1)
  const zoneIdx = s.indexOf('%')
  if (zoneIdx !== -1) s = s.slice(0, zoneIdx)

  const lastColon = s.lastIndexOf(':')
  if (lastColon !== -1 && s.slice(lastColon + 1).includes('.')) {
    const v4Int = ipv4ToInt(s.slice(lastColon + 1))
    if (v4Int === null) return null
    const hi = ((v4Int >>> 16) & 0xffff).toString(16)
    const lo = (v4Int & 0xffff).toString(16)
    s = `${s.slice(0, lastColon)}:${hi}:${lo}`
  }

  const halves = s.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : []
  if (halves.length === 1 && left.length !== 8) return null
  if (halves.length === 2 && left.length + right.length >= 8) return null
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0
  const groups = [...left, ...Array(missing).fill('0'), ...right]
  if (groups.length !== 8) return null
  const nums: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    nums.push(parseInt(g, 16))
  }
  return nums
}

export function isPrivateIp(raw: string): boolean {
  let s = String(raw || '').trim()
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1)
  const zoneIdx = s.indexOf('%')
  if (zoneIdx !== -1) s = s.slice(0, zoneIdx)
  const kind = net.isIP(s)
  if (kind === 4) return isPrivateIpv4(s)
  if (kind === 6) {
    const g = expandIpv6(s)
    if (!g) return true
    if (g.every(x => x === 0)) return true
    if (g.slice(0, 7).every(x => x === 0) && g[7] === 1) return true
    if ((g[0] & 0xfe00) === 0xfc00) return true
    if ((g[0] & 0xffc0) === 0xfe80) return true
    if ((g[0] & 0xffc0) === 0xfec0) return true
    if ((g[0] & 0xff00) === 0xff00) return true
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true
    const isMapped = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && (g[5] === 0xffff || g[5] === 0)
    const isNat64 = g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0
    if (isMapped || isNat64) {
      const v4 = `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`
      return isPrivateIpv4(v4)
    }
    if (g[0] === 0x2002) {
      const v4 = `${(g[1] >>> 8) & 0xff}.${g[1] & 0xff}.${(g[2] >>> 8) & 0xff}.${g[2] & 0xff}`
      return isPrivateIpv4(v4)
    }
    return false
  }
  return true
}

export interface SafeHostOptions {
  port?: number
  allowedPorts?: number[]
  allowedHostSuffixes?: string[]
  label?: string
}

export function isBlockedHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!h) return true
  if (BLOCKED_HOSTNAMES.has(h)) return true
  if (h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.home.arpa')) return true
  return false
}

function isLocalTestLoopbackAllowed(host: string): boolean {
  if (config.isProd || process.env.BW_ALLOW_LOCAL_TEST_ENDPOINTS !== 'true') return false
  const h = host.trim().toLowerCase().replace(/\.$/, '')
  return h === 'localhost' || h === '127.0.0.1' || h === '::1'
}

export async function assertSafeExternalHost(
  rawHost: string,
  opts: SafeHostOptions = {},
): Promise<{ host: string; addresses: { address: string; family: number }[] }> {
  const label = opts.label || 'External host'
  let host = String(rawHost || '').trim().toLowerCase()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (!host || /\s|[/?#@\\]/.test(host)) throw bad(`${label}: invalid hostname`)
  if (opts.port !== undefined) {
    if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) throw bad(`${label}: invalid port`)
    if (opts.allowedPorts?.length && !opts.allowedPorts.includes(opts.port)) {
      throw bad(`${label}: port ${opts.port} is not allowed`)
    }
  }
  if (isLocalTestLoopbackAllowed(host)) {
    const addr = host === '::1' ? '::1' : '127.0.0.1'
    return { host, addresses: [{ address: addr, family: host === '::1' ? 6 : 4 }] }
  }
  if (isBlockedHostname(host)) throw bad(`${label}: private or local host is not allowed`)
  if (opts.allowedHostSuffixes?.length) {
    const clean = host.replace(/\.$/, '')
    const matched = opts.allowedHostSuffixes.some(s => {
      const suf = s.toLowerCase().replace(/^\./, '')
      return clean === suf || clean.endsWith('.' + suf)
    })
    if (!matched) throw bad(`${label}: host "${host}" is not on the approved domain allowlist`)
  }
  const literalKind = net.isIP(host)
  if (literalKind) {
    if (isPrivateIp(host)) throw bad(`${label}: private or reserved IP address is not allowed`)
    return { host, addresses: [{ address: host, family: literalKind }] }
  }
  let resolved: { address: string; family: number }[]
  try {
    resolved = await dns.lookup(host, { all: true, verbatim: true })
  } catch {
    throw bad(`${label}: could not resolve host "${host}"`)
  }
  if (!resolved.length) throw bad(`${label}: host "${host}" did not resolve`)
  for (const r of resolved) {
    if (isPrivateIp(r.address)) {
      throw bad(`${label}: host resolves to a private or reserved network address`)
    }
  }
  return { host, addresses: resolved }
}

export interface SafeUrlOptions {
  allowHttpInDev?: boolean
  allowedPorts?: number[]
  allowedHostSuffixes?: string[]
  label?: string
}

export async function assertSafeExternalUrl(
  rawUrl: string,
  opts: SafeUrlOptions = {},
): Promise<{ url: URL; addresses: { address: string; family: number }[] }> {
  const label = opts.label || 'External URL'
  let url: URL
  try {
    url = new URL(String(rawUrl || '').trim())
  } catch {
    throw bad(`${label}: invalid URL`)
  }
  const allowHttp = Boolean((opts.allowHttpInDev && !config.isProd) || isLocalTestLoopbackAllowed(url.hostname))
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw bad(`${label}: must use HTTPS`)
  }
  if (url.username || url.password) {
    throw bad(`${label}: embedded URL credentials are not allowed`)
  }
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80
  const { addresses } = await assertSafeExternalHost(url.hostname, {
    port,
    allowedPorts: opts.allowedPorts,
    allowedHostSuffixes: opts.allowedHostSuffixes,
    label,
  })
  return { url, addresses }
}

export async function readBoundedResponse(res: Response, maxBytes: number): Promise<Buffer> {
  const cl = Number(res.headers.get('content-length') || 0)
  if (Number.isFinite(cl) && cl > maxBytes) {
    try {
      await res.body?.cancel()
    } catch {
      /* ignore */
    }
    throw bad(`Remote response exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB)`)
  }
  if (!res.body) return Buffer.alloc(0)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw bad(`Remote response exceeds maximum allowed size (${Math.round(maxBytes / 1024)} KB)`)
      }
      chunks.push(value)
    }
  } finally {
    try {
      reader.releaseLock()
    } catch {
      /* ignore */
    }
  }
  return Buffer.concat(
    chunks.map(c => Buffer.from(c.buffer, c.byteOffset, c.byteLength)),
    total,
  )
}

export async function readBoundedText(res: Response, maxBytes = 512 * 1024): Promise<string> {
  return (await readBoundedResponse(res, maxBytes)).toString('utf8')
}

export interface SafeFetchOptions extends Omit<RequestInit, 'redirect'> {
  timeoutMs?: number
  maxRedirects?: number
  allowHttpInDev?: boolean
  allowedPorts?: number[]
  allowedHostSuffixes?: string[]
  label?: string
  /** Largest response header block accepted, in bytes. Some bank websites send more than the usual 16 KB. */
  maxHeaderSize?: number
}

async function pinnedFetch(
  url: URL,
  pinned: { address: string; family: number },
  init: { method?: string; headers: Headers; body?: RequestInit['body']; signal?: AbortSignal; maxHeaderSize?: number },
): Promise<Response> {
  const isHttps = url.protocol === 'https:'
  const mod = isHttps ? https : http
  const hdrs: Record<string, string> = {}
  init.headers.forEach((v, k) => {
    hdrs[k] = v
  })
  let bodyBuf: Buffer | null = null
  if (init.body !== undefined && init.body !== null) {
    if (typeof init.body === 'string') bodyBuf = Buffer.from(init.body, 'utf8')
    else if (Buffer.isBuffer(init.body)) bodyBuf = init.body
    else if (init.body instanceof Uint8Array) bodyBuf = Buffer.from(init.body.buffer, init.body.byteOffset, init.body.byteLength)
    else if (init.body instanceof ArrayBuffer) bodyBuf = Buffer.from(init.body)
    else if (init.body instanceof URLSearchParams) bodyBuf = Buffer.from(init.body.toString(), 'utf8')
    else {
      const ab = await new Response(init.body).arrayBuffer()
      bodyBuf = Buffer.from(ab)
    }
    if (bodyBuf && !hdrs['content-length'] && !hdrs['transfer-encoding']) {
      hdrs['content-length'] = String(bodyBuf.byteLength)
    }
  }
  const pinnedLookup = (_host: string, opts: any, cb?: any) => {
    const fn = typeof opts === 'function' ? opts : cb
    const all = typeof opts === 'object' && opts?.all
    if (all) fn(null, [{ address: pinned.address, family: pinned.family }])
    else fn(null, pinned.address, pinned.family)
  }
  return await new Promise<Response>((resolve, reject) => {
    const reqOpts: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method: (init.method || 'GET').toUpperCase(),
      headers: hdrs,
      lookup: pinnedLookup as any,
      ...(init.maxHeaderSize ? { maxHeaderSize: init.maxHeaderSize } : {}),
      ...(isHttps ? { servername: net.isIP(url.hostname) ? undefined : url.hostname } : {}),
    }
    const req = mod.request(reqOpts, res => {
      const resHeaders = new Headers()
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined) continue
        if (Array.isArray(v)) for (const item of v) resHeaders.append(k, item)
        else resHeaders.set(k, v)
      }
      const status = res.statusCode ?? 200
      const noBody = status === 204 || status === 205 || status === 304 || reqOpts.method === 'HEAD'
      const body = noBody ? null : (Readable.toWeb(res) as unknown as ReadableStream)
      resolve(new Response(body, { status, statusText: res.statusMessage || '', headers: resHeaders }))
    })
    const onAbort = () => {
      const err = init.signal?.reason ?? new DOMException('The operation was aborted', 'AbortError')
      req.destroy(err instanceof Error ? err : new Error(String(err)))
    }
    if (init.signal) {
      if (init.signal.aborted) {
        onAbort()
        return
      }
      init.signal.addEventListener('abort', onAbort, { once: true })
    }
    req.on('error', err => {
      init.signal?.removeEventListener('abort', onAbort)
      reject(err)
    })
    req.on('close', () => {
      init.signal?.removeEventListener('abort', onAbort)
    })
    if (bodyBuf && bodyBuf.byteLength > 0) req.end(bodyBuf)
    else req.end()
  })
}

export const DEMO_NO_OUTSIDE = 'The demo account does not connect to outside services. In the real system this works.'

/** The demo account never sends anything out of this server, whatever a person sets up inside it. */
export function assertMayGoOutside(): void {
  if (isDemoWorkspace()) throw bad(DEMO_NO_OUTSIDE)
}

/** Plain fetch to a fixed address of a service we use. Any address a person can type goes through safeFetch. */
export async function outsideFetch(url: string, init?: RequestInit): Promise<Response> {
  assertMayGoOutside()
  return fetch(url, init)
}

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<Response> {
  assertMayGoOutside()
  const {
    timeoutMs = 15_000,
    maxRedirects = 0,
    allowHttpInDev = false,
    allowedPorts,
    allowedHostSuffixes,
    label,
    maxHeaderSize,
    headers: initHeaders,
    signal: externalSignal,
    ...rest
  } = opts
  let currentUrl = rawUrl
  let hops = 0
  const headers = new Headers(initHeaders as HeadersInit | undefined)

  for (;;) {
    const { url, addresses } = await assertSafeExternalUrl(currentUrl, {
      allowHttpInDev,
      allowedPorts,
      allowedHostSuffixes,
      label,
    })
    const pinned = addresses[0]
    if (!pinned) throw bad(`${label || 'External request'}: no safe network address resolved`)
    const timeoutSig = AbortSignal.timeout(timeoutMs)
    const signal = externalSignal ? AbortSignal.any([externalSignal, timeoutSig]) : timeoutSig
    const res = await pinnedFetch(url, pinned, {
      method: rest.method,
      headers,
      body: rest.body,
      signal,
      maxHeaderSize,
    })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc || hops >= maxRedirects) {
        try {
          await res.body?.cancel()
        } catch {
          /* ignore */
        }
        if (hops >= maxRedirects && loc) throw bad(`${label || 'External request'}: redirects are not permitted`)
        return res
      }
      try {
        await res.body?.cancel()
      } catch {
        /* ignore */
      }
      const next = new URL(loc, url)
      if (next.origin !== url.origin) {
        headers.delete('authorization')
        headers.delete('cookie')
        headers.delete('x-api-key')
        headers.delete('cf-aig-authorization')
      }
      currentUrl = next.toString()
      hops++
      continue
    }
    return res
  }
}
