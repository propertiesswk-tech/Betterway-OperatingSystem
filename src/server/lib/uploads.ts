// Files of any size, sent in pieces. A request through the web address may carry about 100 MB and last about 100
// seconds, so a large file goes up piece by piece; a piece that fails is sent again, and an upload that was cut off
// goes on from the pieces already here. What happens with the finished file is up to its purpose: each purpose
// (a bank statement, a calling list, a file on a record) registers who may upload and what to do at the end.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyRequest } from 'fastify'
import type { SessionUser } from '../auth'
import { q } from '../db'
import { openStored, putParts, removeStored, storage } from '../integrations/storage'
import { bad, HttpError, notFound, nowIso } from '../util'

export const CHUNK_BYTES = 8 * 1024 * 1024
/** Pieces per file: at 8 MB each, 160 GB. A larger file gets larger pieces up to this many. */
const MAX_CHUNKS = 20_000

export interface FinishedUpload {
  fileName: string
  mime: string
  size: number
  /** The stored name, for `openStored` / `removeStored`. */
  stored: string
}

export interface UploadPurpose {
  /** Refuses (throws) when this person may not upload this file for this target. Called at the start and at the end. */
  check(user: SessionUser, target: Record<string, unknown>, file: { fileName: string; mime: string; size: number }): void
  /** Takes the finished file; what it returns is the answer to the browser. */
  finish(req: FastifyRequest, user: SessionUser, target: Record<string, unknown>, file: FinishedUpload): Promise<Record<string, unknown>> | Record<string, unknown>
}

const purposes = new Map<string, UploadPurpose>()
export function registerUploadPurpose(name: string, purpose: UploadPurpose): void {
  purposes.set(name, purpose)
}

interface UploadRow {
  id: string
  user_id: number
  purpose: string
  target_json: string
  file_name: string
  mime: string
  size: number
  chunk_size: number
  chunk_count: number
  status: string
  result_json: string
}

const purposeOf = (name: string): UploadPurpose => {
  const p = purposes.get(name)
  if (!p) throw bad('Unknown kind of upload')
  return p
}

function rowFor(user: SessionUser, id: string): UploadRow {
  const row = q.get<UploadRow>(`SELECT * FROM uploads WHERE id = ?`, String(id))
  if (!row || Number(row.user_id) !== Number(user.id)) throw notFound('Upload not found. Start it again.')
  return row
}

const received = (id: string) => q.all<{ idx: number }>(`SELECT idx FROM upload_chunks WHERE upload_id = ? ORDER BY idx`, id).map((r) => Number(r.idx))

export function startUpload(user: SessionUser, input: { purpose?: unknown; target?: unknown; fileName?: unknown; mime?: unknown; size?: unknown }) {
  const purpose = String(input.purpose ?? '')
  const target = input.target && typeof input.target === 'object' && !Array.isArray(input.target) ? (input.target as Record<string, unknown>) : {}
  const fileName = String(input.fileName ?? '').replace(/[\r\n\0/\\]/g, '_').trim().slice(-180) || 'file'
  const mime = String(input.mime || 'application/octet-stream').split(';')[0]!.trim().toLowerCase().slice(0, 120)
  const size = Number(input.size)
  if (!Number.isSafeInteger(size) || size <= 0) throw bad('The file is empty')
  purposeOf(purpose).check(user, target, { fileName, mime, size })
  const chunkSize = CHUNK_BYTES * Math.ceil(size / (CHUNK_BYTES * MAX_CHUNKS))
  if (chunkSize > 64 * 1024 * 1024) throw new HttpError(413, 'The file is too large to store')
  const id = crypto.randomBytes(18).toString('hex')
  const now = nowIso()
  q.run(
    `INSERT INTO uploads(id, user_id, purpose, target_json, file_name, mime, size, chunk_size, chunk_count, status, result_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '{}', ?, ?)`,
    id, user.id, purpose, JSON.stringify(target), fileName, mime, size, chunkSize, Math.ceil(size / chunkSize), now, now,
  )
  return { id, chunkSize, chunkCount: Math.ceil(size / chunkSize), received: [] as number[] }
}

export function uploadStatus(user: SessionUser, id: string) {
  const row = rowFor(user, id)
  return { id: row.id, status: row.status, chunkSize: Number(row.chunk_size), chunkCount: Number(row.chunk_count), received: received(row.id), result: row.status === 'complete' ? JSON.parse(row.result_json) : null }
}

export async function putChunk(user: SessionUser, id: string, rawIdx: unknown, body: Buffer): Promise<void> {
  const row = rowFor(user, id)
  if (row.status !== 'open') throw new HttpError(409, 'This upload is already finished')
  const idx = Number(rawIdx)
  const count = Number(row.chunk_count)
  if (!Number.isInteger(idx) || idx < 0 || idx >= count) throw bad('Unknown piece of the file')
  const want = idx === count - 1 ? Number(row.size) - Number(row.chunk_size) * (count - 1) : Number(row.chunk_size)
  if (!Buffer.isBuffer(body) || body.byteLength !== want) throw bad(`Piece ${idx + 1} did not arrive whole. Send it again.`)
  const { key } = await storage.putObject(`uploads-parts/${row.id}/${String(idx).padStart(6, '0')}`, body, 'application/octet-stream')
  // Sent twice (the answer to the first was lost): the same place, the same bytes.
  q.run(
    `INSERT INTO upload_chunks(upload_id, idx, size, stored_name) VALUES (?, ?, ?, ?)
     ON CONFLICT(upload_id, idx) DO UPDATE SET size = excluded.size, stored_name = excluded.stored_name`,
    row.id, idx, body.byteLength, key,
  )
  q.run(`UPDATE uploads SET updated_at = ? WHERE id = ?`, nowIso(), row.id)
}

export async function finishUpload(req: FastifyRequest, user: SessionUser, id: string): Promise<Record<string, unknown>> {
  const row = rowFor(user, id)
  if (row.status === 'complete') return JSON.parse(row.result_json) as Record<string, unknown>
  const parts = q.all<{ idx: number; size: number; stored_name: string }>(`SELECT idx, size, stored_name FROM upload_chunks WHERE upload_id = ? ORDER BY idx`, row.id)
  const have = new Set(parts.map((p) => Number(p.idx)))
  const missing = Array.from({ length: Number(row.chunk_count) }, (_, i) => i).filter((i) => !have.has(i))
  if (missing.length) throw new HttpError(409, `${missing.length} piece(s) of the file have not arrived yet`)
  // Only one request finishes it, even when the browser asks twice.
  if (q.run(`UPDATE uploads SET status = 'finishing', updated_at = ? WHERE id = ? AND status = 'open'`, nowIso(), row.id).changes !== 1) {
    throw new HttpError(409, 'This upload is being finished')
  }
  try {
    const purpose = purposeOf(row.purpose)
    const target = JSON.parse(row.target_json) as Record<string, unknown>
    const file = { fileName: row.file_name, mime: row.mime, size: Number(row.size) }
    purpose.check(user, target, file)
    const stored = parts.length === 1 ? parts[0]!.stored_name : await putParts(`uploads-parts/${row.id}/list.json`, parts.map((p) => p.stored_name), file.size)
    const result = await purpose.finish(req, user, target, { ...file, stored })
    q.run(`UPDATE uploads SET status = 'complete', result_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(result), nowIso(), row.id)
    q.run(`DELETE FROM upload_chunks WHERE upload_id = ?`, row.id)
    return result
  } catch (err) {
    q.run(`UPDATE uploads SET status = 'open', updated_at = ? WHERE id = ?`, nowIso(), row.id)
    throw err
  }
}

/** Uploads left unfinished for two days are removed with their pieces; the record of finished ones after a week. */
export async function purgeAbandonedUploads(): Promise<void> {
  const before = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
  for (const row of q.all<{ id: string }>(`SELECT id FROM uploads WHERE status <> 'complete' AND updated_at < ? LIMIT 200`, before(48))) {
    for (const part of q.all<{ stored_name: string }>(`SELECT stored_name FROM upload_chunks WHERE upload_id = ?`, row.id)) await removeStored(part.stored_name)
    q.run(`DELETE FROM upload_chunks WHERE upload_id = ?`, row.id)
    q.run(`DELETE FROM uploads WHERE id = ?`, row.id)
  }
  q.run(`DELETE FROM uploads WHERE status = 'complete' AND updated_at < ?`, before(24 * 7))
}

/** A stored file as a file on this machine's disk, for readers that need one. The caller removes it with `done`. */
export async function toTempFile(stored: string): Promise<{ path: string; done: () => void }> {
  const src = await openStored(stored)
  if (!src) throw notFound('The file is missing from storage')
  const file = path.join(os.tmpdir(), `bw-file-${crypto.randomBytes(9).toString('hex')}`)
  const done = () => fs.rmSync(file, { force: true })
  try {
    await pipeline(src, fs.createWriteStream(file, { mode: 0o600 }))
  } catch (err) {
    done()
    throw err
  }
  return { path: file, done }
}
