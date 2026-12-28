/**
 * Small updates of the phone apps: the build sends them signed, a phone gets one only when it was made for its own
 * native parts, every file is checked, and nobody is asked to install anything unless the native parts changed.
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-app-updates-'))
process.env.DATA_DIR = path.join(root, 'data')
process.env.NODE_ENV = 'test'
process.env.BW_CMS_REVALIDATE_SECRET = 'release-secret-for-the-test-only'
delete process.env.BW_APP_BUILD
delete process.env.BW_APP_VERSION

const { openDatabase, q } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
openDatabase(path.join(root, 'main.db'))
syncSchema()
const { buildApp } = await import('../src/server/app')
// @ts-expect-error a plain script without types
const { publish, readExport } = await import('../scripts/publish-app-update.mjs')
const app = await buildApp()
const url = await app.listen({ port: 0, host: '127.0.0.1' })
const SECRET = process.env.BW_CMS_REVALIDATE_SECRET
const RUNTIME = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)

/** The folder `expo export` leaves behind. */
function exported(code: string, at: string, runtimeVersion = RUNTIME, version = '4.16.0'): string {
  const dir = fs.mkdtempSync(path.join(root, 'export-'))
  fs.mkdirSync(path.join(dir, '_expo/static/js/android'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'assets'))
  fs.writeFileSync(path.join(dir, '_expo/static/js/android/entry.hbc'), code.repeat(100_000))
  fs.writeFileSync(path.join(dir, 'assets/logo'), 'picture')
  fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify({ version: 0, bundler: 'metro', fileMetadata: { android: { bundle: '_expo/static/js/android/entry.hbc', assets: [{ path: 'assets/logo', ext: 'png' }] } } }))
  fs.writeFileSync(path.join(dir, 'update.json'), JSON.stringify({ runtimeVersion, createdAt: at, expoClient: { name: 'Betterway OS', version, android: { versionCode: 69 } } }))
  return dir
}
const ask = (runtime: string, current?: string, channel = 'mobile') =>
  fetch(`${url}/api/v1/public/app-updates/${channel}`, { headers: { accept: 'multipart/mixed,application/expo+json,application/json', 'expo-platform': 'android', 'expo-protocol-version': '1', 'expo-runtime-version': runtime, ...(current ? { 'expo-current-update-id': current } : {}) } })
const quiet = { url, secret: SECRET, channel: 'mobile', log: () => {} }

// Nothing published yet: "nothing new", in the form the app understands.
const none = await ask(RUNTIME)
assert.equal(none.status, 204)
assert.equal(none.headers.get('expo-protocol-version'), '1')

// The build publishes; the phone with these native parts gets exactly the files the build made.
const first = exported('one', '2026-12-20T10:00:00.000Z')
await publish({ ...quiet, dir: first })
const res = await ask(RUNTIME)
assert.equal(res.status, 200)
assert.match(String(res.headers.get('content-type')), /^application\/expo\+json/)
const m = (await res.json()) as any
assert.match(m.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
assert.equal(m.runtimeVersion, RUNTIME)
assert.equal(m.extra.expoClient.version, '4.16.0', 'the app reads its version from here')
assert.equal(m.assets[0].fileExtension, '.png')
for (const [asset, file] of [[m.launchAsset, '_expo/static/js/android/entry.hbc'], [m.assets[0], 'assets/logo']] as const) {
  const got = Buffer.from(await (await fetch(new URL(asset.url, url))).arrayBuffer())
  assert.ok(got.equals(fs.readFileSync(path.join(first, file))), `${file} arrives unchanged`)
  assert.equal(crypto.createHash('sha256').update(got).digest('base64url'), asset.hash, 'and passes the check of the app')
  assert.equal(crypto.createHash('md5').update(got).digest('hex'), asset.key, 'and has the name it has inside the app file')
}
const packed = await app.inject({ method: 'GET', url: m.launchAsset.url, headers: { 'accept-encoding': 'gzip' } })
assert.equal(packed.headers['content-encoding'], 'gzip')
assert.equal(zlib.gunzipSync(packed.rawPayload).length, 300_000, 'the code travels packed')

// Already there, other native parts, another app, not a phone: nothing.
assert.equal((await ask(RUNTIME, m.id)).status, 204, 'a phone that has it is left alone')
assert.equal((await ask(OTHER)).status, 204, 'never an update made for other native parts')
assert.equal((await ask(RUNTIME, undefined, 'inside')).status, 204, 'the two apps are kept apart')
assert.equal((await fetch(`${url}/api/v1/public/app-updates/other`)).status, 404)

// The next one replaces it, sends only what is new, and an older one never comes back.
let sent = 0
const counting = { ...quiet, fetcher: (u: string, o: RequestInit) => { if (o.method === 'PUT') sent += 1; return fetch(u, o) } }
await publish({ ...counting, dir: exported('two', '2026-12-21T10:00:00.000Z', RUNTIME, '4.16.1') })
assert.equal(sent, 1, 'the picture was already here')
const second = (await (await ask(RUNTIME, m.id)).json()) as any
assert.equal(second.extra.expoClient.version, '4.16.1')
await publish({ ...quiet, dir: exported('two', '2026-12-21T12:00:00.000Z', RUNTIME, '4.16.1') })
assert.equal(((await (await ask(RUNTIME)).json()) as any).id, second.id, 'the same files again are not a new update')
await publish({ ...quiet, dir: first })
assert.equal(((await (await ask(RUNTIME)).json()) as any).id, second.id, 'sending an old update again changes nothing')
await publish({ ...quiet, dir: exported('new parts', '2026-12-22T10:00:00.000Z', OTHER, '4.17.0') })
assert.equal(((await (await ask(RUNTIME)).json()) as any).id, second.id, 'phones with the older app file keep their last update')

// A new machine without the files on its disk brings them back from storage.
fs.rmSync(path.join(root, 'data/app-files/updates'), { recursive: true, force: true })
assert.equal((await fetch(new URL(second.launchAsset.url, url))).status, 200)

// Nobody else can send an update.
const { update } = readExport(first, JSON.parse(fs.readFileSync(path.join(first, 'update.json'), 'utf8')))
const evil = JSON.stringify({ ...update, createdAt: '2026-12-26T00:00:00.000Z' })
const post = (headers: Record<string, string>) => app.inject({ method: 'POST', url: '/api/v1/public/app-updates/mobile/publish', headers: { 'content-type': 'application/json', ...headers }, payload: evil })
const sign = (secret: string, ts: string, body = evil) => `sha256=${crypto.createHmac('sha256', secret).update(['publish', 'mobile', crypto.createHash('sha256').update(body).digest('hex'), ts].join('|')).digest('hex')}`
const now = String(Math.floor(Date.now() / 1000))
assert.equal((await post({})).statusCode, 401, 'without a signature')
assert.equal((await post({ 'x-betterway-timestamp': now, 'x-betterway-signature': sign('guess', now) })).statusCode, 401, 'with a wrong secret')
assert.equal((await post({ 'x-betterway-timestamp': '1700000000', 'x-betterway-signature': sign(SECRET, '1700000000') })).statusCode, 401, 'with an old signature')
assert.equal((await post({ 'x-betterway-timestamp': now, 'x-betterway-signature': sign(SECRET, now, '{}') })).statusCode, 401, 'with the signature of something else')
await assert.rejects(publish({ ...quiet, secret: 'guess', dir: first }), /401/)
process.env.BW_APP_UPDATE_SECRET = 'a-secret-only-the-build-knows'
await assert.rejects(publish({ ...quiet, dir: first }), /401/, 'the secret the website also knows no longer counts')
await publish({ ...quiet, secret: 'a-secret-only-the-build-knows', dir: first })
delete process.env.BW_APP_UPDATE_SECRET
const damaged = 'c'.repeat(64)
const put = await app.inject({ method: 'PUT', url: `/api/v1/public/app-updates/mobile/files/${damaged}`, headers: { 'content-type': 'application/vnd.betterway.update-file', 'x-betterway-timestamp': now, 'x-betterway-signature': `sha256=${crypto.createHmac('sha256', SECRET).update(['file', 'mobile', damaged, now].join('|')).digest('hex')}` }, payload: 'x' })
assert.equal(put.statusCode, 400, 'a file damaged on the way is refused')

// A newer app file is named on the Apps page when it has other native parts than the phone. Nobody is asked to install it.
q.run(`INSERT INTO settings(key, value, updated_at) VALUES ('release:mobile_latest', ?, ?), ('release:inside_latest', ?, ?)`,
  JSON.stringify({ version: '4.18.0', build: 72, notes: '', publishedAt: '', runtimeVersion: RUNTIME }), 'now', JSON.stringify({ version: '1.5.0', build: 18, notes: '', publishedAt: '', runtimeVersion: RUNTIME }), 'now')
const status = async (path: string, headers: Record<string, string>) => (await app.inject({ method: 'GET', url: path, headers })).json() as Record<string, unknown>
const os_ = '/api/v1/mobile/update-status'
const inside = '/api/inside/update-status'
const PUSH = ['needsUpdate', 'updateRequired', 'forceUpdate', 'updateAvailable', 'forceReload']
const pushed = (r: Record<string, unknown>) => PUSH.some(k => Boolean(r[k]))
for (const [path, build, runtime, newer, why] of [
  [os_, '69', RUNTIME, false, 'the change arrives by itself'],
  [os_, '69', OTHER, true, 'other native parts'],
  [os_, '68', '', true, 'an app from before this cannot update itself'],
  [os_, '72', OTHER, true, 'also when the number of the app file was not raised'],
  [os_, '72', '', false, 'the newest one'],
  [os_, '73', RUNTIME, false, 'a small update raised the number past the app file'],
  [os_, '12', '', true, 'a very old app'],
  [inside, '16', RUNTIME, false, 'the change arrives by itself'],
  [inside, '16', OTHER, true, 'other native parts'],
  [inside, '3', '', true, 'a very old app'],
] as const) {
  const r = await status(path, { 'x-bw-app-build': build, ...(runtime ? { 'x-bw-app-runtime': runtime } : {}) })
  assert.equal(r.newerFile, newer, `${path} ${build}: ${why}`)
  assert.equal(pushed(r), false, `${path} ${build}: nobody is pushed to update`)
}
assert.equal(pushed(await status(os_, {})), false, 'also not an app that does not say its build')
// Only an Owner can stop an old build.
process.env.BW_MOBILE_MIN_BUILD = '60'
process.env.BW_INSIDE_MIN_BUILD = '10'
assert.deepEqual([pushed(await status(os_, { 'x-bw-app-build': '59' })), pushed(await status(os_, { 'x-bw-app-build': '60' }))], [true, false])
assert.deepEqual([pushed(await status(inside, { 'x-bw-app-build': '9' })), pushed(await status(inside, { 'x-bw-app-build': '10' }))], [true, false])
delete process.env.BW_MOBILE_MIN_BUILD
delete process.env.BW_INSIDE_MIN_BUILD
assert.equal((await status(inside, {})).updateAvailable, false, 'the browser version has nothing to install')

// Both apps are set up for it, each for its own channel, and only a real build switches it on.
for (const [dir, channel] of [['mobile-native', 'mobile'], ['mobile-inside', 'inside']] as const) {
  const file = path.resolve(import.meta.dirname, '..', dir)
  const { expo } = JSON.parse(fs.readFileSync(path.join(file, 'app.json'), 'utf8'))
  const { createRequire } = await import('node:module')
  const make = createRequire(import.meta.url)(path.join(file, 'app.config.js')) as (c: unknown) => any
  delete process.env.BW_RUNTIME_VERSION
  assert.equal(make({ config: expo }).updates.enabled, false, `${dir}: a developer's build does not look for updates`)
  process.env.BW_RUNTIME_VERSION = RUNTIME
  const made = make({ config: expo })
  assert.deepEqual([made.updates.enabled, made.runtimeVersion, made.updates.url], [true, RUNTIME, `https://os.betterwaymortgages.ae/api/v1/public/app-updates/${channel}`])
  assert.equal(made.android.package, expo.android.package, `${dir}: the other settings stay`)
}

await app.close()
fs.rmSync(root, { recursive: true, force: true })
console.log('app-updates: ok')
process.exit(0)
