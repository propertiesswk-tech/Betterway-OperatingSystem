// Upload of any size in pieces: start, send the pieces, finish. See lib/uploads.ts.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import { HttpError } from '../util'
import { body } from './helpers'
import { finishUpload, putChunk, startUpload, uploadStatus } from '../lib/uploads'
import { forbidden } from '../util'

const user = (req: FastifyRequest) => {
  if (!req.user) throw new HttpError(401, 'Authentication required')
  if (req.user.party_id) throw forbidden('Staff only')
  return req.user
}

export const uploadRoutes: FastifyPluginAsync = async (app) => {
  // Pieces arrive as plain bytes. Only on these routes: the parser belongs to this plugin.
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 65 * 1024 * 1024 }, (_req, data, done) => done(null, data))

  app.post('/api/v1/uploads', async (req, reply) => {
    const res = startUpload(user(req), body(req))
    reply.code(201)
    return { ok: true, upload: res }
  })

  app.get('/api/v1/uploads/:id', async (req) => ({ ok: true, upload: uploadStatus(user(req), (req.params as { id: string }).id) }))

  // The general limit on requests would slow a large file down: pieces have their own.
  app.put('/api/v1/uploads/:id/chunks/:idx', { config: { rateLimit: { max: 3000, timeWindow: '1 minute' } }, bodyLimit: 65 * 1024 * 1024 }, async (req) => {
    const { id, idx } = req.params as { id: string; idx: string }
    await putChunk(user(req), id, idx, req.body as Buffer)
    return { ok: true }
  })

  app.post('/api/v1/uploads/:id/complete', async (req) => ({ ok: true, ...(await finishUpload(req, user(req), (req.params as { id: string }).id)) }))
}
