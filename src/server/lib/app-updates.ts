/**
 * Small updates of the phone apps, without a new app file (the Expo Updates protocol, version 1).
 *
 * The build sends the app's JavaScript and pictures here, signed. A phone asks when it opens; it gets an update only
 * when the update was made for exactly the native parts it has (`runtimeVersion`), checks each file against its
 * SHA-256 and starts it the next time the app opens. Older updates of other app files stay available, so a phone
 * that has not installed the newest app file still gets the last update made for it.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { dirs } from '../config'
import { q } from '../db'
import { openStored, removeStored, storage } from '../integrations/storage'
import type { AppChannel } from '../../shared/app-release-notes'
import { bad, nowIso, safeJson } from '../util'

export interface UpdateFile {
  sha256: string
  /** The name the app gives the file: the MD5 of its content, the same as inside the app file. */
  key: string
  ext: string
  contentType: string
}

export interface AppUpdate {
  id: string
  runtimeVersion: string
  version: string
  build: number
  createdAt: string
  /** The app's public settings, which the app reads while it runs. */
  expoClient: Record<string, unknown>
  launch: UpdateFile
  assets: UpdateFile[]
}

interface Book {
  files: Record<string, { stored: string; size: number; savedAt: string }>
  /** Newest first. */
  updates: AppUpdate[]
}

export const UPDATE_FILE_MIME = 'application/vnd.betterway.update-file'
/** The hosting refuses larger requests. */
export const MAX_UPDATE_FILE = 30 * 1024 * 1024
const SHA = /^[a-f0-9]{64}$/
const KEPT_PER_RUNTIME = 2
const KEPT_RUNTIMES = 4
const UPLOAD_GRACE_MS = 24 * 60 * 60 * 1000

const bookKey = (channel: AppChannel) => `release:${channel}_updates`

function readBook(channel: AppChannel): Book {
  const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, bookKey(channel))
  const b = row?.value ? safeJson<Partial<Book> | null>(row.value, null) : null
  return { files: b?.files ?? {}, updates: Array.isArray(b?.updates) ? b.updates : [] }
}

function writeBook(channel: AppChannel, book: Book): void {
  q.run(
    `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    bookKey(channel),
    JSON.stringify(book),
    nowIso(),
  )
}

const cacheFile = (sha256: string, gz = false) => {
  const dir = path.join(dirs.data, 'app-files', 'updates')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, gz ? `${sha256}.gz` : sha256)
}
const sha256Of = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex')

/** Which of these files the build still has to send. */
export function missingUpdateFiles(channel: AppChannel, files: unknown): string[] {
  const have = readBook(channel).files
  return [...new Set((Array.isArray(files) ? files : []).map(String).filter(f => SHA.test(f) && !have[f]))]
}

export async function saveUpdateFile(channel: AppChannel, sha256: string, content: Buffer): Promise<void> {
  if (!SHA.test(sha256) || !content.length) throw bad('Send the file and its check')
  if (sha256Of(content) !== sha256) throw bad('The file was damaged on the way')
  const put = await storage.putObject(`app-updates/${channel}/${sha256}`, content, 'application/octet-stream')
  fs.writeFileSync(cacheFile(sha256), content, { mode: 0o600 })
  const book = readBook(channel)
  book.files[sha256] = { stored: put.driver === 'supabase' ? `sb:${put.key}` : put.key, size: content.length, savedAt: nowIso() }
  writeBook(channel, book)
}

function fileOf(raw: unknown): UpdateFile {
  const f = (raw ?? {}) as Record<string, unknown>
  const file = { sha256: String(f.sha256 ?? ''), key: String(f.key ?? ''), ext: String(f.ext ?? ''), contentType: String(f.contentType ?? '') }
  if (!SHA.test(file.sha256) || !/^[\w-]{8,80}$/.test(file.key) || !/^[a-z0-9]{1,8}$/i.test(file.ext) || !/^[\w.+-]+\/[\w.+-]+$/.test(file.contentType)) throw bad('A file of the update is not described correctly')
  return file
}

/** Makes an update available to the phones, once all its files are here. */
export async function publishUpdate(channel: AppChannel, raw: Record<string, unknown>): Promise<AppUpdate> {
  const createdAt = new Date(String(raw.createdAt ?? ''))
  const update: AppUpdate = {
    id: String(raw.id ?? '').toLowerCase(),
    runtimeVersion: String(raw.runtimeVersion ?? ''),
    version: String(raw.version ?? ''),
    build: Number(raw.build) || 0,
    createdAt: Number.isFinite(createdAt.getTime()) ? createdAt.toISOString() : '',
    expoClient: raw.expoClient && typeof raw.expoClient === 'object' ? (raw.expoClient as Record<string, unknown>) : {},
    launch: fileOf(raw.launch),
    assets: (Array.isArray(raw.assets) ? raw.assets : []).map(fileOf),
  }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(update.id) || !/^[a-f0-9]{40,64}$/.test(update.runtimeVersion) || !/^\d+\.\d+\.\d+$/.test(update.version) || !update.createdAt || createdAt.getTime() > Date.now() + 10 * 60_000) {
    throw bad('The update is not described correctly')
  }
  const book = readBook(channel)
  const lost = [update.launch, ...update.assets].filter(f => !book.files[f.sha256])
  if (lost.length) throw bad(`${lost.length} files of the update did not arrive`)
  const newest = book.updates.find(u => u.runtimeVersion === update.runtimeVersion)
  if (newest && (newest.id === update.id || newest.createdAt >= update.createdAt)) return newest
  // A merge that did not touch the app makes the same files again: the phones have nothing to load for it.
  const sameAs = (u: AppUpdate) => JSON.stringify([u.launch, u.assets, u.expoClient])
  if (newest && sameAs(newest) === sameAs(update)) return newest

  const kept = new Map<string, number>()
  book.updates = [update, ...book.updates].filter(u => {
    const n = kept.get(u.runtimeVersion) ?? 0
    if (n >= KEPT_PER_RUNTIME || (!n && kept.size >= KEPT_RUNTIMES)) return false
    kept.set(u.runtimeVersion, n + 1)
    return true
  })
  const used = new Set(book.updates.flatMap(u => [u.launch.sha256, ...u.assets.map(a => a.sha256)]))
  const gone = Object.entries(book.files).filter(([sha, f]) => !used.has(sha) && Date.now() - Date.parse(f.savedAt) > UPLOAD_GRACE_MS)
  for (const [sha] of gone) delete book.files[sha]
  writeBook(channel, book)
  for (const [sha, f] of gone) {
    await removeStored(f.stored)
    fs.rmSync(cacheFile(sha), { force: true })
    fs.rmSync(cacheFile(sha, true), { force: true })
  }
  return update
}

export const latestUpdate = (channel: AppChannel, runtimeVersion: string): AppUpdate | undefined =>
  readBook(channel).updates.find(u => u.runtimeVersion === runtimeVersion)

/** The answer a phone understands. Addresses are relative, so they stay on the server the phone asked. */
export function updateManifest(channel: AppChannel, u: AppUpdate): Record<string, unknown> {
  const asset = (f: UpdateFile, ext: string) => ({
    hash: Buffer.from(f.sha256, 'hex').toString('base64url'),
    key: f.key,
    contentType: f.contentType,
    fileExtension: `.${ext}`,
    url: `/api/v1/public/app-updates/${channel}/files/${f.sha256}`,
  })
  return {
    id: u.id,
    createdAt: u.createdAt,
    runtimeVersion: u.runtimeVersion,
    launchAsset: asset(u.launch, 'bundle'),
    assets: u.assets.map(a => asset(a, a.ext)),
    metadata: {},
    extra: { expoClient: u.expoClient },
  }
}

const restoring = new Map<string, Promise<boolean>>()

/** A file of an update from this server's disk, brought back from storage when the machine is new. */
export async function openUpdateFile(channel: AppChannel, sha256: string, gzip: boolean): Promise<{ path: string; gzip: boolean; size: number } | null> {
  const entry = SHA.test(sha256) ? readBook(channel).files[sha256] : undefined
  if (!entry) return null
  const full = cacheFile(sha256)
  if (!fs.existsSync(full)) {
    let job = restoring.get(sha256)
    if (!job) {
      job = (async () => {
        const from = await openStored(entry.stored)
        if (!from) return false
        const tmp = `${full}.${crypto.randomUUID()}.tmp`
        try {
          await pipeline(from, fs.createWriteStream(tmp, { mode: 0o600 }))
          if (sha256Of(fs.readFileSync(tmp)) !== sha256) return false
          fs.renameSync(tmp, full)
          return true
        } finally {
          fs.rmSync(tmp, { force: true })
        }
      })().finally(() => restoring.delete(sha256))
      restoring.set(sha256, job)
    }
    if (!(await job)) return null
  }
  // The code shrinks to less than half; pictures do not, and are small.
  if (!gzip || entry.size < 256 * 1024) return { path: full, gzip: false, size: entry.size }
  const packed = cacheFile(sha256, true)
  if (!fs.existsSync(packed)) {
    const tmp = `${packed}.${crypto.randomUUID()}.tmp`
    fs.writeFileSync(tmp, await new Promise<Buffer>((done, fail) => zlib.gzip(fs.readFileSync(full), (err, out) => (err ? fail(err) : done(out)))), { mode: 0o600 })
    fs.renameSync(tmp, packed)
  }
  return { path: packed, gzip: true, size: fs.statSync(packed).size }
}
