import crypto from 'node:crypto'
import fs from 'node:fs'
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { extractProxyClientIp } from '../app'
import { latestUpdate, MAX_UPDATE_FILE, missingUpdateFiles, openUpdateFile, publishUpdate, saveUpdateFile, UPDATE_FILE_MIME, updateManifest } from '../lib/app-updates'
import { checkDbRateLimit } from '../lib/pg-pubsub'
import { extractRawBody, timingSafeStringEqual } from '../lib/website-security'
import type { AppChannel } from '../../shared/app-release-notes'
import { HttpError, notFound } from '../util'
import { webhookSecret } from './app-download'

const BASE = '/api/v1/public/app-updates/:channel'

function channelOf(req: FastifyRequest): AppChannel {
  const c = (req.params as { channel: string }).channel
  if (c !== 'mobile' && c !== 'inside') throw notFound('Unknown app')
  return c
}

/**
 * What is sent here runs on every phone, and the website knows the release secret too. So once BW_APP_UPDATE_SECRET is
 * set, only that one counts.
 */
const updateSecret = () => (process.env.BW_APP_UPDATE_SECRET ?? '').trim() || webhookSecret()

/** Only the build may send updates: HMAC-SHA256 of "what|channel|check|unix time" with that secret, for ten minutes. */
function assertFromBuild(req: FastifyRequest, what: string, check: string): void {
  const secret = updateSecret()
  const ts = String(req.headers['x-betterway-timestamp'] ?? '')
  const expected = `sha256=${crypto.createHmac('sha256', secret || crypto.randomBytes(32)).update([what, channelOf(req), check, ts].join('|')).digest('hex')}`
  const fresh = /^\d{10}$/.test(ts) && Math.abs(Date.now() / 1000 - Number(ts)) < 600
  if (!secret || !fresh || !timingSafeStringEqual(String(req.headers['x-betterway-signature'] ?? ''), expected)) throw new HttpError(401, 'This request was not accepted.')
}
const bodyCheck = (req: FastifyRequest) => crypto.createHash('sha256').update(extractRawBody(req)).digest('hex')

/** Small updates of the two phone apps. The phones read, the build writes. */
export const appUpdateRoutes: FastifyPluginAsync = async app => {
  const limited = (req: FastifyRequest, what: string, max: number) => {
    if (!checkDbRateLimit(`app-update-${what}:${extractProxyClientIp(req) || 'unknown'}`, max, 60 * 60).allowed) throw new HttpError(429, 'Too many requests from this connection. Please try again later.')
  }

  app.get(BASE, async (req, reply) => {
    limited(req, 'ask', 1200)
    const channel = channelOf(req)
    reply.headers({ 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' })
    const update = req.headers['expo-platform'] === 'android' ? latestUpdate(channel, String(req.headers['expo-runtime-version'] ?? '')) : undefined
    if (!update || String(req.headers['expo-current-update-id'] ?? '').toLowerCase() === update.id) return reply.code(204).send()
    return reply.header('content-type', 'application/expo+json').send(JSON.stringify(updateManifest(channel, update)))
  })

  app.get(`${BASE}/files/:sha256`, async (req, reply) => {
    limited(req, 'file', 6000)
    const file = await openUpdateFile(channelOf(req), String((req.params as { sha256: string }).sha256), /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')))
    if (!file) throw notFound('This file is not available')
    if (file.gzip) reply.header('content-encoding', 'gzip')
    return reply
      .headers({ 'content-type': 'application/octet-stream', 'content-length': String(file.size), 'cache-control': 'public, max-age=31536000, immutable', vary: 'accept-encoding' })
      .send(fs.createReadStream(file.path))
  })

  app.post(`${BASE}/missing`, async req => {
    assertFromBuild(req, 'missing', bodyCheck(req))
    return { ok: true, missing: missingUpdateFiles(channelOf(req), (req.body as { files?: unknown })?.files) }
  })

  app.addContentTypeParser(UPDATE_FILE_MIME, { parseAs: 'buffer', bodyLimit: MAX_UPDATE_FILE }, (_req, body, done) => done(null, body))
  app.put(`${BASE}/files/:sha256`, { bodyLimit: MAX_UPDATE_FILE }, async req => {
    const sha256 = String((req.params as { sha256: string }).sha256)
    assertFromBuild(req, 'file', sha256)
    if (!Buffer.isBuffer(req.body)) throw new HttpError(400, 'Send the file')
    await saveUpdateFile(channelOf(req), sha256, req.body)
    return { ok: true }
  })

  app.post(`${BASE}/publish`, { bodyLimit: 2 * 1024 * 1024 }, async req => {
    assertFromBuild(req, 'publish', bodyCheck(req))
    const update = await publishUpdate(channelOf(req), (req.body ?? {}) as Record<string, unknown>)
    return { ok: true, id: update.id, version: update.version, createdAt: update.createdAt, files: 1 + update.assets.length }
  })
}
