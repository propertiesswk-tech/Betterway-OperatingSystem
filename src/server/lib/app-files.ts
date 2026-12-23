/**
 * The Android app files, handed out by this server under the company's own address.
 *
 * A new version reaches the server in one of two ways: the build sends the file here (signed), or the server fetches
 * it once from the private release store. Phones and browsers only ever see this server's own links.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { dirs } from '../config'
import { q } from '../db'
import { openStored, removeStored, storage } from '../integrations/storage'
import type { AppChannel } from '../../shared/app-release-notes'
import { bad, nowIso, safeJson } from '../util'

export type { AppChannel }

export interface AppFile {
  stored: string
  sha256: string
  size: number
  version: string
  build: number
  savedAt: string
}

export const APK_MIME = 'application/vnd.android.package-archive'
const MAX_APK_BYTES = 200 * 1024 * 1024
const FILE_KEY: Record<AppChannel, string> = { mobile: 'release:mobile_file', inside: 'release:inside_file' }

const cacheDir = () => {
  const dir = path.join(dirs.data, 'app-files')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
const cachePath = (sha256: string) => path.join(cacheDir(), `${sha256}.apk`)

export function currentAppFile(channel: AppChannel): AppFile | null {
  const row = q.get<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, FILE_KEY[channel])
  const f = row?.value ? safeJson<AppFile | null>(row.value, null) : null
  return f && /^[a-f0-9]{64}$/.test(String(f.sha256)) && f.stored ? f : null
}

/** 1.2.10 is newer than 1.2.9; the build number decides between equal versions. */
export function isNewerApp(a: { version: string; build: number }, b: { version: string; build: number }): boolean {
  const pa = a.version.split('.').map(Number)
  const pb = b.version.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  return a.build > b.build
}

/** Checks the file while it arrives, keeps it in the company's storage and makes it the current one. */
export async function saveAppFile(
  channel: AppChannel,
  meta: { version: string; build: number; sha256?: string },
  source: Readable,
): Promise<AppFile> {
  const tmp = path.join(cacheDir(), `${crypto.randomUUID()}.tmp`)
  const hash = crypto.createHash('sha256')
  let size = 0
  let head = Buffer.alloc(0)
  try {
    await pipeline(
      source,
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const c of chunks) {
          size += c.length
          if (size > MAX_APK_BYTES) throw bad('The app file is too large')
          if (head.length < 4) head = Buffer.concat([head, c.subarray(0, 4)])
          hash.update(c)
          yield c
        }
      },
      fs.createWriteStream(tmp, { mode: 0o600 }),
    )
    // An Android app file is a zip archive.
    if (head.subarray(0, 4).toString('latin1') !== 'PK\x03\x04') throw bad('This is not an Android app file')
    const sha256 = hash.digest('hex')
    if (meta.sha256 && meta.sha256.toLowerCase() !== sha256) throw bad('The app file was damaged on the way')

    const before = currentAppFile(channel)
    const put = await storage.putObject(`app-files/${channel}-${sha256}.apk`, fs.readFileSync(tmp), APK_MIME)
    fs.renameSync(tmp, cachePath(sha256))
    const file: AppFile = {
      stored: put.driver === 'supabase' ? `sb:${put.key}` : put.key,
      sha256,
      size,
      version: meta.version,
      build: meta.build,
      savedAt: nowIso(),
    }
    q.run(
      `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      FILE_KEY[channel],
      JSON.stringify(file),
      file.savedAt,
    )
    if (before && before.sha256 !== sha256) {
      await removeStored(before.stored)
      fs.rmSync(cachePath(before.sha256), { force: true })
    }
    return file
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

const restoring = new Map<string, Promise<boolean>>()

/** The file on this server's disk, brought back from storage when the machine is new. */
export async function openAppFile(file: AppFile): Promise<Readable | null> {
  const full = cachePath(file.sha256)
  if (!fs.existsSync(full)) {
    let job = restoring.get(file.sha256)
    if (!job) {
      job = (async () => {
        const from = await openStored(file.stored)
        if (!from) return false
        const tmp = `${full}.${crypto.randomUUID()}.tmp`
        try {
          await pipeline(from, fs.createWriteStream(tmp, { mode: 0o600 }))
          const ok = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex') === file.sha256
          if (ok) fs.renameSync(tmp, full)
          return ok
        } finally {
          fs.rmSync(tmp, { force: true })
        }
      })().finally(() => restoring.delete(file.sha256))
      restoring.set(file.sha256, job)
    }
    if (!(await job)) return null
  }
  return fs.createReadStream(full)
}
