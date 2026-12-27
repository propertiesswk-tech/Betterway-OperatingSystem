#!/usr/bin/env node
/**
 * Sends a small update of a phone app to Betterway OS: the output of `npx expo export --platform android`.
 *
 *   WEBHOOK_SECRET=… BW_OS_URL=https://… node scripts/publish-app-update.mjs <mobile|inside> <export folder>
 *
 * The export folder also holds update.json: { runtimeVersion, createdAt, expoClient }, written by the build with
 * `--describe` while the export is made, so the time is the time of the code and not of the sending.
 */
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', json: 'application/json', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', db: 'application/octet-stream' }
const hash = (algorithm, data) => crypto.createHash(algorithm).update(data).digest('hex')

/** The update as the server wants it, and where each file is. */
export function readExport(dir, { runtimeVersion, createdAt, expoClient }) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf8')).fileMetadata?.android
  if (!meta?.bundle) throw new Error(`${dir} has no Android export`)
  const paths = {}
  const file = (rel, ext, contentType) => {
    const data = fs.readFileSync(path.join(dir, rel))
    const sha256 = hash('sha256', data)
    paths[sha256] = path.join(dir, rel)
    return { sha256, key: hash('md5', data), ext, contentType }
  }
  const launch = file(meta.bundle, 'bundle', 'application/javascript')
  const assets = meta.assets.map(a => file(a.path, a.ext, TYPES[a.ext.toLowerCase()] ?? 'application/octet-stream'))
  const id = hash('sha256', JSON.stringify([runtimeVersion, createdAt, launch.sha256, assets.map(a => a.sha256)])).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5')
  const update = { id, runtimeVersion, version: expoClient.version, build: expoClient.android?.versionCode, createdAt, expoClient, launch, assets }
  return { update, paths }
}

export async function publish({ url, secret, channel, dir, fetcher = fetch, log = console.log, tries = 10 }) {
  const { update, paths } = readExport(dir, JSON.parse(fs.readFileSync(path.join(dir, 'update.json'), 'utf8')))
  const base = `${url.replace(/\/$/, '')}/api/v1/public/app-updates/${channel}`
  const send = async (method, door, what, body, type, check = hash('sha256', body)) => {
    for (let attempt = 1; ; attempt += 1) {
      const ts = String(Math.floor(Date.now() / 1000))
      const signature = `sha256=${crypto.createHmac('sha256', secret).update([what, channel, check, ts].join('|')).digest('hex')}`
      const res = await fetcher(`${base}/${door}`, { method, headers: { 'content-type': type, 'x-betterway-timestamp': ts, 'x-betterway-signature': signature }, body }).catch(err => ({ ok: false, status: 0, text: async () => String(err?.message ?? err) }))
      if (res.ok) return res.json()
      const text = (await res.text()).slice(0, 300)
      // 404 or no answer: the new server may still be starting.
      const worthWaiting = !res.status || res.status === 404 || res.status === 429 || res.status >= 500
      if (attempt >= tries || !worthWaiting) throw new Error(`${door}: answer ${res.status} ${text}`)
      await new Promise(done => setTimeout(done, attempt * 5000))
    }
  }
  const { missing } = await send('POST', 'missing', 'missing', JSON.stringify({ files: Object.keys(paths) }), 'application/json')
  for (const sha of missing) await send('PUT', `files/${sha}`, 'file', fs.readFileSync(paths[sha]), 'application/vnd.betterway.update-file', sha)
  const done = await send('POST', 'publish', 'publish', JSON.stringify(update), 'application/json')
  log(`Update ${done.version} (${done.id}) is ready for phones with the native parts ${update.runtimeVersion.slice(0, 12)}: ${done.files} files, ${missing.length} sent.`)
  return done
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const [channel, dir] = process.argv.slice(2)
  if (channel === '--describe') {
    // Run inside the app's folder: node ../scripts/publish-app-update.mjs --describe dist
    const expoClient = JSON.parse(execFileSync('npx', ['expo', 'config', '--type', 'public', '--json'], { encoding: 'utf8' }))
    const runtimeVersion = process.env.BW_RUNTIME_VERSION
    if (!/^[a-f0-9]{40,64}$/.test(runtimeVersion ?? '')) throw new Error('BW_RUNTIME_VERSION is missing')
    fs.writeFileSync(path.join(dir, 'update.json'), JSON.stringify({ runtimeVersion, createdAt: new Date().toISOString(), expoClient }))
  } else if (!/^(mobile|inside)$/.test(channel ?? '') || !dir) {
    throw new Error('Say which app (mobile or inside) and where its export is')
  } else if (!process.env.WEBHOOK_SECRET) {
    console.log('::warning::No signing secret is set, so the update was not sent. Phones keep the version they have.')
  } else {
    await publish({ url: process.env.BW_OS_URL || 'https://os.betterwaymortgages.ae', secret: process.env.WEBHOOK_SECRET, channel, dir })
  }
}
