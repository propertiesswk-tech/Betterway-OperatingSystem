/**
 * App downloads come from the company's own server: no redirect to, and no mention of, where the builds are kept.
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-app-files-'))
process.env.DATA_DIR = dir
process.env.NODE_ENV = 'test'
process.env.BW_CMS_REVALIDATE_SECRET = 'app-files-test-secret-0123456789abcdef'
process.env.BW_GITHUB_REPO = 'example/private-app'
process.env.BW_GITHUB_TOKEN = 'test-token'

const { mainDb, openDatabase, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { buildApp } = await import('../src/server/app')
const { setReleaseSourceForTests } = await import('../src/server/routes/app-download')

const NO_TRACE = /github|commit|\bsha\b|releaseUrl|"tag"|example\/private-app|token|BW_[A-Z]/i
const apk = (text: string) => Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from(text.repeat(200))])
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex')

const db = openDatabase(path.join(dir, 'app-files.db'))
await runInDb(db, async () => {
  syncSchema()
  await seedReference()
  const app = await buildApp(db)
  const big = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), crypto.randomBytes(34 * 1024 * 1024)])
  app.get('/api/public/app/test-big', async (_req, reply) => reply.type('application/zip').send(big))

  // Nothing published yet: a plain answer, and no redirect anywhere.
  setReleaseSourceForTests(async () => new Response('{}', { status: 404 }))
  const none = await app.inject({ url: '/api/public/app/apk' })
  assert.equal(none.statusCode, 404)
  assert.equal(none.headers.location, undefined)
  assert.doesNotMatch(none.body, NO_TRACE)

  // A version in the private store is fetched once, with the server's token, checked, and handed out from here.
  const v1 = apk('version one ')
  const calls: Array<{ url: string; auth: string | null; accept: string | null }> = []
  setReleaseSourceForTests(async (url, opts) => {
    const h = new Headers(opts?.headers as HeadersInit)
    calls.push({ url, auth: h.get('authorization'), accept: h.get('accept') })
    if (url.includes('/releases/tags/')) {
      return Response.json({
        name: 'Betterway OS v5.0.1 build 70 (Android APK/AAB · abc1234)',
        body: 'Rebuilt on verified merge (abc1234). https://github.com/example/private-app/commit/abc1234',
        published_at: '2026-12-20T08:00:00Z',
        assets: [{ name: 'Betterway-Mortgages-Android-v5.0.1.apk', url: 'https://api.github.com/repos/example/private-app/releases/assets/1', size: v1.length, digest: `sha256:${sha(v1)}` }],
      })
    }
    return new Response(new Uint8Array(v1))
  })
  const got = await app.inject({ url: '/api/public/app/apk' })
  assert.equal(got.statusCode, 200)
  assert.equal(got.headers.location, undefined)
  assert.equal(got.headers['content-type'], 'application/vnd.android.package-archive')
  assert.equal(got.headers['content-disposition'], 'attachment; filename="Betterway-OS-5.0.1.apk"')
  assert.ok(got.rawPayload.equals(v1), 'the file arrives whole')
  assert.doesNotMatch(JSON.stringify(got.headers), NO_TRACE)
  assert.ok(calls.every((c) => c.auth === 'Bearer test-token'))
  assert.equal(calls.at(-1)!.accept, 'application/octet-stream')
  const before = calls.length
  await app.inject({ url: '/api/public/app/apk' })
  assert.equal(calls.length, before, 'the second download is served from here')

  // What the pages and phones are told.
  for (const url of ['/api/public/app/info', '/api/v1/public/mobile-release', '/api/v1/public/inside-release', '/api/inside/update-status', '/api/v1/mobile/update-status?build=1']) {
    const res = await app.inject({ url })
    assert.equal(res.statusCode, 200, url)
    assert.doesNotMatch(res.body, NO_TRACE, `${url} must not say where the apps are built`)
  }
  const info = (await app.inject({ url: '/api/v1/public/mobile-release' })).json()
  assert.equal(info.version, '5.0.1')
  assert.equal(info.build, 70)
  assert.match(info.androidApkUrl, /\/api\/public\/app\/apk$/)

  // The build can send the file itself; the signature covers the file.
  const v2 = apk('version two ')
  const send = (file: Buffer, over: Record<string, string> = {}, secret = process.env.BW_CMS_REVALIDATE_SECRET!) => {
    const h = { version: '1.4.0', build: '20', sha: sha(v2), ts: String(Math.floor(Date.now() / 1000)), ...over }
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(['inside', h.version, h.build, h.sha, h.ts].join('|')).digest('hex')}`
    return app.inject({
      method: 'PUT',
      url: '/api/v1/public/inside-release/file',
      headers: {
        'content-type': 'application/vnd.android.package-archive',
        'x-bw-app-version': h.version,
        'x-bw-app-build': h.build,
        'x-bw-file-sha256': h.sha,
        'x-betterway-timestamp': h.ts,
        'x-betterway-signature': sig,
      },
      payload: file,
    })
  }
  setReleaseSourceForTests(async () => new Response('{}', { status: 404 }))
  assert.equal((await send(v2, {}, 'wrong-secret')).statusCode, 401)
  assert.equal((await send(v2, { ts: String(Math.floor(Date.now() / 1000) - 3600) })).statusCode, 401, 'an old signature is refused')
  assert.equal((await send(apk('something else '))).statusCode, 400, 'a changed file is refused')
  assert.equal((await send(Buffer.from('<html>'), { sha: sha(Buffer.from('<html>')) })).statusCode, 400, 'only an Android app file is accepted')
  assert.equal((await app.inject({ url: '/api/public/inside/apk' })).statusCode, 404)
  const sent = await send(v2)
  assert.equal(sent.statusCode, 200, sent.body)
  const inside = await app.inject({ url: '/api/public/inside/apk' })
  assert.ok(inside.rawPayload.equals(v2))
  assert.equal(inside.headers['content-disposition'], 'attachment; filename="Betterway-Inside-1.4.0.apk"')

  // A new machine has an empty disk cache: the file comes back from the company's storage.
  fs.rmSync(path.join(dir, 'app-files'), { recursive: true, force: true })
  assert.ok((await app.inject({ url: '/api/public/inside/apk' })).rawPayload.equals(v2))

  // The hosting refuses a sized answer of 32 MB or more, and both apps are larger: big files must leave in pieces.
  assert.equal((await send(big, { sha: sha(big) })).statusCode, 200)
  await app.listen({ port: 0, host: '127.0.0.1' })
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`
  for (const url of ['/api/public/inside/apk', '/api/public/app/test-big']) {
    const download = await fetch(base + url)
    assert.equal(download.status, 200)
    assert.equal(download.headers.get('content-length'), null, 'a large file must not announce its size')
    assert.ok(Buffer.from(await download.arrayBuffer()).equals(big), 'the file must arrive complete')
  }
  const small = await fetch(`${base}/api/public/app/info`)
  assert.ok(Number(small.headers.get('content-length')) > 0, 'small answers stay as they were')
  assert.equal(small.headers.get('cache-control'), 'private, no-store', 'no browser or network may keep answers of the system')
  await app.close()
})
db.close()
mainDb.close()
fs.rmSync(dir, { recursive: true, force: true })
console.log('PASS: app downloads come from our own server and say nothing about where the apps are built')
process.exit(0)
