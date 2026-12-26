import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { config, dirs } from '../config'
import { isDemoWorkspace } from '../db'
import { getSetting, SETTING_DEFAULTS } from '../settings'
import { bad } from '../util'

export const CLIENT_VAULT_BUCKET = 'client-vault'
const R2_ACCOUNT_ID_RE = /^[a-f0-9]{16,64}$/i
const MAX_STREAM_BUFFER_BYTES = Math.max(50, config.maxUploadMb * 2) * 1024 * 1024

let testLocalRootOverride: string | null = null
export function setLocalStorageRootForTests(dir: string | null): void {
  testLocalRootOverride = dir ? path.resolve(dir) : null
}

/** Files of the demo account: a folder of their own, emptied when the demo starts again. */
export const demoUploadsRoot = (): string => path.resolve(dirs.demo, 'uploads')
/** The demo account may keep this much; the folder is on the server's own small disk. */
const DEMO_FILES_MAX_BYTES = 150 * 1024 * 1024

function localRoot(): string {
  if (isDemoWorkspace()) return demoUploadsRoot()
  return testLocalRootOverride ?? path.resolve(dirs.uploads)
}

function folderBytes(dir: string): number {
  if (!fs.existsSync(dir)) return 0
  let total = 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) total += fs.statSync(path.join(e.parentPath, e.name)).size
  }
  return total
}

function safeSetting(key: string): string {
  try {
    const val = getSetting(key)
    return typeof val === 'string' ? val : ''
  } catch {
    const def = SETTING_DEFAULTS[key]
    return typeof def === 'string' ? def : ''
  }
}

export const isR2Name = (n: string) => n.startsWith('r2:') || n.startsWith('s3:')
export const isSupabaseName = (n: string) => n.startsWith('sb:') || n.startsWith('supabase:')

function stripKnownPrefix(raw: string): { hint: 'r2' | 'supabase' | 'auto'; key: string } {
  // The demo account has no cloud storage: a name that points to it can only mean a file of the demo itself.
  if (isDemoWorkspace()) return { hint: 'auto', key: raw.replace(/^(r2|s3|sb|supabase):/, '') }
  if (raw.startsWith('r2:')) return { hint: 'r2', key: raw.slice(3) }
  if (raw.startsWith('s3:')) return { hint: 'r2', key: raw.slice(3) }
  if (raw.startsWith('sb:')) return { hint: 'supabase', key: raw.slice(3) }
  if (raw.startsWith('supabase:')) return { hint: 'supabase', key: raw.slice(9) }
  return { hint: 'auto', key: raw }
}

function r2Settings() {
  const accountId = (safeSetting('r2_account_id') || process.env.R2_ACCOUNT_ID || '').trim()
  const accessKeyId = (safeSetting('r2_access_key_id') || process.env.R2_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || '').trim()
  const secretAccessKey = (safeSetting('r2_secret_access_key') || process.env.R2_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || '').trim()
  const bucket = (safeSetting('r2_bucket') || process.env.R2_BUCKET || process.env.S3_BUCKET || '').trim()
  const endpoint = (process.env.R2_ENDPOINT || process.env.S3_ENDPOINT || '').trim()
  const region = (process.env.S3_REGION || 'auto').trim() || 'auto'
  return { accountId, accessKeyId, secretAccessKey, bucket, endpoint, region }
}

export const r2Configured = (): boolean => {
  if (isDemoWorkspace()) return false
  const c = r2Settings()
  return Boolean((c.endpoint || c.accountId) && c.accessKeyId && c.secretAccessKey && c.bucket)
}

export const useR2 = (): boolean => safeSetting('storage_provider') === 'r2' && r2Configured()

function supabaseSettings() {
  const url = (safeSetting('supabase_url') || config.supabaseUrl || '').trim()
  const serviceKey = (safeSetting('supabase_service_key') || config.supabaseServiceRoleKey || '').trim()
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || CLIENT_VAULT_BUCKET).trim() || CLIENT_VAULT_BUCKET
  return { url, serviceKey, bucket }
}

export const supabaseConfigured = (): boolean => {
  if (isDemoWorkspace()) return false
  const s = supabaseSettings()
  return Boolean(s.url && s.serviceKey)
}

let s3Client: S3Client | null = null
let s3Sig = ''
function s3(): S3Client {
  if (isDemoWorkspace()) throw bad('The demo account has no cloud storage')
  const c = r2Settings()
  if (!c.endpoint && !R2_ACCOUNT_ID_RE.test(c.accountId)) {
    throw bad('Invalid Cloudflare R2 Account ID format (expected 16–64 hex characters)')
  }
  const sig = `${c.endpoint}|${c.accountId}|${c.region}|${c.accessKeyId}|${c.secretAccessKey}`
  if (!s3Client || s3Sig !== sig) {
    s3Client = new S3Client({
      region: c.region,
      endpoint: c.endpoint || `https://${c.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: Boolean(c.endpoint),
      credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
    })
    s3Sig = sig
  }
  return s3Client
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest()
}

function encodeRfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

function buildS3PresignedGetUrl(
  c: ReturnType<typeof r2Settings>,
  cleanKey: string,
  expiresSec: number,
): string {
  const endpoint = c.endpoint || `https://${c.accountId}.r2.cloudflarestorage.com`
  const base = new URL(endpoint)
  const usePathStyle = Boolean(c.endpoint)
  const host = usePathStyle ? base.host : `${c.bucket}.${base.host}`
  const basePath = base.pathname.replace(/\/+$/, '')
  const encodedKey = cleanKey.split('/').map(encodeRfc3986).join('/')
  const canonicalUri = usePathStyle
    ? `${basePath}/${encodeRfc3986(c.bucket)}/${encodedKey}`
    : `${basePath}/${encodedKey}`

  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const scope = `${dateStamp}/${c.region}/s3/aws4_request`

  const params: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${c.accessKeyId}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', 'host'],
  ]
  params.sort((a, b) => a[0].localeCompare(b[0]))
  const canonicalQuery = params.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&')
  const canonicalRequest = `GET\n${canonicalUri}\n${canonicalQuery}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`
  const hashReq = crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex')
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${hashReq}`

  const kDate = hmacSha256(`AWS4${c.secretAccessKey}`, dateStamp)
  const kRegion = hmacSha256(kDate, c.region)
  const kService = hmacSha256(kRegion, 's3')
  const kSigning = hmacSha256(kService, 'aws4_request')
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex')

  return `${base.protocol}//${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`
}

let sbClient: SupabaseClient | null = null
let sbSig = ''
function supabaseAdmin(): SupabaseClient {
  if (isDemoWorkspace()) throw bad('The demo account has no cloud storage')
  const s = supabaseSettings()
  if (!s.url || !s.serviceKey) throw bad('Supabase Storage is not configured')
  const sig = `${s.url}|${s.serviceKey}`
  if (!sbClient || sbSig !== sig) {
    sbClient = createClient(s.url, s.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    sbSig = sig
  }
  return sbClient
}

/** Saves a file in its own private Supabase bucket (made on first use), apart from the client files. */
export async function supabasePutPrivate(bucket: string, key: string, body: Buffer, contentType: string): Promise<void> {
  const sb = supabaseAdmin()
  const { error: bucketErr } = await sb.storage.createBucket(bucket, { public: false })
  if (bucketErr && !/already exists|duplicate/i.test(bucketErr.message)) {
    throw new Error(`STORAGE_FAILED: ${bucketErr.message}`)
  }
  if (bucketErr) {
    const { data, error } = await sb.storage.getBucket(bucket)
    if (error || !data) throw new Error(`STORAGE_FAILED: ${error?.message || `cannot read bucket ${bucket}`}`)
    if (data.public) throw new Error(`STORAGE_FAILED: bucket ${bucket} is public; make it private first`)
  }
  const { error } = await sb.storage.from(bucket).upload(sanitizeStorageKey(key), body, { contentType, upsert: true })
  if (error) throw new Error(`STORAGE_FAILED: ${error.message}`)
}

async function streamToBuffer(s: NodeJS.ReadableStream | ReadableStream<Uint8Array>): Promise<Buffer> {
  if ('getReader' in s && typeof s.getReader === 'function') {
    const reader = s.getReader()
    const chunks: Buffer[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > MAX_STREAM_BUFFER_BYTES) throw bad('File exceeds maximum allowed upload buffer size')
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
      }
    } finally {
      reader.releaseLock()
    }
    return Buffer.concat(chunks, total)
  }
  const chunks: Buffer[] = []
  let total = 0
  for await (const x of s as NodeJS.ReadableStream) {
    const chunk = Buffer.isBuffer(x) ? x : Buffer.from(x as any)
    total += chunk.byteLength
    if (total > MAX_STREAM_BUFFER_BYTES) {
      throw bad('File exceeds maximum allowed upload buffer size')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, total)
}

/**
 * Normalizes and validates object keys against path traversal (`..`, NUL, drive roots, absolute paths).
 */
export function sanitizeStorageKey(rawKey: string): string {
  if (!rawKey || typeof rawKey !== 'string' || rawKey.includes('\0')) {
    throw bad('Invalid storage key')
  }
  const normalized = rawKey.trim().replace(/\\/g, '/')
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw bad('Invalid storage path: absolute or drive-prefixed keys are forbidden')
  }
  const segments = normalized.split('/').filter(Boolean)
  if (segments.length === 0) throw bad('Invalid storage path')
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.includes('..')) {
      throw bad('Invalid storage path: path traversal rejected')
    }
  }
  return segments.join('/')
}

/** Strict upload root containment preventing prefix traversal (`../uploads_other`) and symlink escape. */
function resolveLocalTarget(rawKey: string, mustExist: boolean): string {
  const clean = sanitizeStorageKey(rawKey)
  const root = localRoot()
  fs.mkdirSync(root, { recursive: true })
  const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep
  const candidate = path.resolve(root, clean)
  if (!candidate.startsWith(rootPrefix)) {
    throw bad('Invalid storage path: outside upload root')
  }
  if (!mustExist) {
    const parent = path.dirname(candidate)
    fs.mkdirSync(parent, { recursive: true })
    const realRoot = fs.realpathSync(root)
    const realRootPrefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep
    const realParent = fs.realpathSync(parent)
    if (realParent !== realRoot && !realParent.startsWith(realRootPrefix)) {
      throw bad('Invalid storage path: symlink escape rejected')
    }
    if (fs.existsSync(candidate)) {
      const realCandidate = fs.realpathSync(candidate)
      if (!realCandidate.startsWith(realRootPrefix)) {
        throw bad('Invalid storage path: symlink escape rejected')
      }
    }
    return candidate
  }
  if (!fs.existsSync(candidate)) return ''
  const realRoot = fs.realpathSync(root)
  const realRootPrefix = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep
  const realCandidate = fs.realpathSync(candidate)
  if (!realCandidate.startsWith(realRootPrefix)) {
    throw bad('Invalid storage path: symlink escape rejected')
  }
  const st = fs.statSync(realCandidate)
  if (!st.isFile()) return ''
  return realCandidate
}

function resolveContainedUpload(stored: string): string | null {
  try {
    const p = resolveLocalTarget(stored, true)
    return p || null
  } catch {
    return null
  }
}

export async function r2Put(key: string, body: Buffer | fs.ReadStream, contentType = 'application/octet-stream') {
  const c = r2Settings()
  const cleanKey = sanitizeStorageKey(key)
  const buf = Buffer.isBuffer(body) ? body : await streamToBuffer(body)
  await s3().send(new PutObjectCommand({ Bucket: c.bucket, Key: cleanKey, Body: buf, ContentType: contentType }))
}

export async function r2Get(key: string): Promise<Readable> {
  const c = r2Settings()
  const cleanKey = sanitizeStorageKey(key)
  const r = await s3().send(new GetObjectCommand({ Bucket: c.bucket, Key: cleanKey }))
  return r.Body as Readable
}

export async function r2Delete(key: string) {
  const c = r2Settings()
  const cleanKey = sanitizeStorageKey(key)
  await s3().send(new DeleteObjectCommand({ Bucket: c.bucket, Key: cleanKey }))
}

export async function r2Test(): Promise<{ ok: boolean; error?: string }> {
  if (!r2Configured()) return { ok: false, error: 'Account id, access key, secret and bucket are required' }
  try {
    await s3().send(new HeadBucketCommand({ Bucket: r2Settings().bucket }))
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) }
  }
}

export type StorageDriver = 'supabase' | 'r2' | 'local'

export function activeStorageDriver(): StorageDriver {
  const pref = safeSetting('storage_provider').toLowerCase()
  if ((pref === 'r2' || pref === 's3') && r2Configured()) return 'r2'
  if (pref === 'supabase' && supabaseConfigured()) return 'supabase'
  if (pref === 'local') {
    if (process.env.STORAGE_PROVIDER?.toLowerCase() === 'supabase' && supabaseConfigured()) return 'supabase'
    if ((process.env.STORAGE_PROVIDER?.toLowerCase() === 'r2' || process.env.STORAGE_PROVIDER?.toLowerCase() === 's3') && r2Configured()) return 'r2'
    if (supabaseConfigured() && config.isProd) return 'supabase'
    if (r2Configured() && config.isProd) return 'r2'
    return 'local'
  }
  if (supabaseConfigured()) return 'supabase'
  if (r2Configured()) return 'r2'
  return 'local'
}

export const storage = {
  driver(): StorageDriver {
    return activeStorageDriver()
  },

  async putObject(
    rawKey: string,
    body: Buffer | Uint8Array | fs.ReadStream,
    contentType = 'application/octet-stream',
  ): Promise<{ key: string; driver: StorageDriver }> {
    const { hint, key: stripped } = stripKnownPrefix(rawKey)
    const cleanKey = sanitizeStorageKey(stripped)
    const buf = Buffer.isBuffer(body)
      ? body
      : body instanceof Uint8Array
        ? Buffer.from(body.buffer, body.byteOffset, body.byteLength)
        : await streamToBuffer(body)
    if (buf.byteLength > MAX_STREAM_BUFFER_BYTES) throw bad('Upload exceeds maximum size')

    const drv: StorageDriver =
      hint === 'r2' && r2Configured()
        ? 'r2'
        : hint === 'supabase' && supabaseConfigured()
          ? 'supabase'
          : activeStorageDriver()

    if (drv === 'supabase') {
      const sb = supabaseSettings()
      const { error } = await supabaseAdmin()
        .storage.from(sb.bucket)
        .upload(cleanKey, buf, { contentType, upsert: true })
      if (error) throw new Error(`STORAGE_FAILED: ${error.message}`)
      return { key: cleanKey, driver: 'supabase' }
    }
    if (drv === 'r2') {
      await r2Put(cleanKey, buf, contentType)
      return { key: `r2:${cleanKey}`, driver: 'r2' }
    }
    if (isDemoWorkspace() && folderBytes(demoUploadsRoot()) + buf.byteLength > DEMO_FILES_MAX_BYTES) {
      throw bad('The demo account is full. Start the demo again to empty it.')
    }
    const target = resolveLocalTarget(cleanKey, false)
    fs.writeFileSync(target, buf)
    return { key: cleanKey, driver: 'local' }
  },

  async getObject(rawKey: string): Promise<Buffer | null> {
    const { hint, key: stripped } = stripKnownPrefix(rawKey)
    const cleanKey = sanitizeStorageKey(stripped)

    if (hint === 'r2' || (hint === 'auto' && activeStorageDriver() === 'r2')) {
      try {
        const s = await r2Get(cleanKey)
        return await streamToBuffer(s)
      } catch (e: any) {
        if (hint === 'r2' && !/NoSuchKey|NotFound|404/i.test(String(e?.message || e?.name || ''))) throw e
        if (hint === 'r2') return null
      }
    }

    if (hint === 'supabase' || (hint === 'auto' && supabaseConfigured())) {
      const sb = supabaseSettings()
      const { data, error } = await supabaseAdmin().storage.from(sb.bucket).download(cleanKey)
      if (!error && data) {
        return Buffer.from(await data.arrayBuffer())
      }
      if (hint === 'supabase') return null
    }

    const full = resolveLocalTarget(cleanKey, true)
    if (!full) return null
    return fs.readFileSync(full)
  },

  async getStream(rawKey: string): Promise<Readable | null> {
    const { hint, key: stripped } = stripKnownPrefix(rawKey)
    const cleanKey = sanitizeStorageKey(stripped)

    if (hint === 'r2' || (hint === 'auto' && activeStorageDriver() === 'r2')) {
      try {
        return await r2Get(cleanKey)
      } catch (e: any) {
        if (hint === 'r2' && !/NoSuchKey|NotFound|404/i.test(String(e?.message || e?.name || ''))) throw e
        if (hint === 'r2') return null
      }
    }

    if (hint === 'supabase' || (hint === 'auto' && supabaseConfigured())) {
      const buf = await storage.getObject(`sb:${cleanKey}`)
      return buf ? Readable.from(buf) : null
    }

    const full = resolveLocalTarget(cleanKey, true)
    if (!full) return null
    return fs.createReadStream(full)
  },

  async getSignedUrl(rawKey: string, expiresSec = 120): Promise<string | null> {
    const { hint, key: stripped } = stripKnownPrefix(rawKey)
    const cleanKey = sanitizeStorageKey(stripped)
    const ttl = Math.max(30, Math.min(3600, Math.trunc(expiresSec)))

    if (hint === 'r2' || (hint === 'auto' && activeStorageDriver() === 'r2' && r2Configured())) {
      const c = r2Settings()
      if (!c.endpoint && !R2_ACCOUNT_ID_RE.test(c.accountId)) {
        throw bad('Invalid Cloudflare R2 Account ID format (expected 16–64 hex characters)')
      }
      return buildS3PresignedGetUrl(c, cleanKey, ttl)
    }

    if (hint === 'supabase' || (hint === 'auto' && activeStorageDriver() === 'supabase' && supabaseConfigured())) {
      const sb = supabaseSettings()
      const { data, error } = await supabaseAdmin()
        .storage.from(sb.bucket)
        .createSignedUrl(cleanKey, ttl, { download: true })
      if (error || !data?.signedUrl) throw new Error(`STORAGE_FAILED: ${error?.message ?? 'no URL'}`)
      return data.signedUrl
    }

    return null
  },

  async deleteObject(rawKey: string): Promise<void> {
    const { hint, key: stripped } = stripKnownPrefix(rawKey)
    const cleanKey = sanitizeStorageKey(stripped)

    if (hint === 'r2' || (hint === 'auto' && activeStorageDriver() === 'r2' && r2Configured())) {
      await r2Delete(cleanKey)
      if (hint === 'r2') return
    }

    if (hint === 'supabase' || (hint === 'auto' && supabaseConfigured())) {
      const sb = supabaseSettings()
      await supabaseAdmin().storage.from(sb.bucket).remove([cleanKey])
      if (hint === 'supabase') return
    }

    const full = resolveLocalTarget(cleanKey, true)
    if (full) fs.rmSync(full, { force: true })
  },
}

// ---- Files kept in pieces: a file of any size is stored as it was sent, piece by piece, with a list of the pieces.
// Its stored name is "parts:<key of the list>". Opened and removed like any other stored file.

const PARTS = 'parts:'
export const isPartsName = (n: string) => n.startsWith(PARTS)

export async function putParts(key: string, parts: string[], size: number): Promise<string> {
  const res = await storage.putObject(key, Buffer.from(JSON.stringify({ parts, size })), 'application/json')
  return `${PARTS}${res.key}`
}

async function readParts(stored: string): Promise<string[] | null> {
  const buf = await storage.getObject(stored.slice(PARTS.length))
  if (!buf) return null
  const list = JSON.parse(buf.toString('utf8')) as { parts?: unknown }
  return Array.isArray(list.parts) ? list.parts.map(String).filter((p) => !isPartsName(p)) : null
}

export async function openStored(stored: string): Promise<Readable | null> {
  if (!stored || typeof stored !== 'string') return null
  if (isPartsName(stored)) {
    const parts = await readParts(stored)
    if (!parts) return null
    return Readable.from(
      (async function* () {
        for (const part of parts) {
          const s = await openStored(part)
          if (!s) throw new Error('A piece of this file is missing from storage')
          yield* s
        }
      })(),
      { objectMode: false },
    )
  }
  if (isR2Name(stored)) return storage.getStream(stored)
  if (isSupabaseName(stored)) return storage.getStream(stored)
  if (supabaseConfigured() && !resolveContainedUpload(stored)) {
    return storage.getStream(`sb:${stored}`)
  }
  const full = resolveContainedUpload(stored)
  if (!full) return null
  return fs.createReadStream(full)
}

export async function persistUpload(stored: string, mime: string): Promise<string> {
  const drv = activeStorageDriver()
  if (drv === 'local') return stored
  const full = resolveContainedUpload(stored)
  if (!full) throw bad('Stored upload file not found')
  const rel = path.relative(fs.realpathSync(localRoot()), full).replace(/\\/g, '/')
  const key = `uploads/${rel}`
  const st = fs.statSync(full)
  if (st.size > MAX_STREAM_BUFFER_BYTES) throw bad('Upload exceeds maximum size')
  const res = await storage.putObject(drv === 'r2' ? `r2:${key}` : `sb:${key}`, fs.readFileSync(full), mime)
  fs.unlinkSync(full)
  return drv === 'supabase' ? `sb:${res.key}` : res.key
}

export async function removeStored(stored: string) {
  try {
    if (isPartsName(stored)) {
      for (const part of (await readParts(stored)) ?? []) await removeStored(part)
      await storage.deleteObject(stored.slice(PARTS.length))
      return
    }
    await storage.deleteObject(stored)
  } catch {
    /* best-effort cleanup */
  }
}
