import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildApp } from '../src/server/app'
import { openDatabase, runInDb } from '../src/server/db'
import { syncSchema } from '../src/server/schema'
import { applySocialMetaToHtml, resolveCanonicalSocialOrigin, resolveSocialMeta } from '../src/server/lib/social-meta'

const ROOT = path.resolve(import.meta.dirname, '..')

// 1. Verify all 3 OG preview JPEGs exist, are valid baseline JPEGs under WhatsApp's 300 KB limit
for (const rel of [
  'public/brand/og-client-portal.jpg',
  'public/brand/og-partner-hub.jpg',
  'public/brand/og-betterway-os.jpg',
]) {
  const abs = path.join(ROOT, rel)
  assert.ok(fs.existsSync(abs), `Missing OG preview image: ${rel}`)
  const buf = fs.readFileSync(abs)
  assert.equal(buf[0], 0xff, `${rel} must start with JPEG SOI marker`)
  assert.equal(buf[1], 0xd8, `${rel} must start with JPEG SOI marker`)
  assert.ok(buf.length < 300_000, `${rel} must stay under WhatsApp 300 KB ceiling (got ${buf.length} bytes)`)
}

// 2. Host allowlist refuses untrusted host injection
assert.equal(
  resolveCanonicalSocialOrigin('evil.example.com', 'https://os.betterwaymortgages.ae'),
  'https://os.betterwaymortgages.ae',
)
assert.equal(
  resolveCanonicalSocialOrigin('hub.betterwaymortgages.ae', 'https://os.betterwaymortgages.ae'),
  'https://hub.betterwaymortgages.ae',
)
assert.equal(
  resolveCanonicalSocialOrigin('portal.betterwaymortgages.ae:443', 'https://os.betterwaymortgages.ae'),
  'https://portal.betterwaymortgages.ae',
)

// 3. Unit checks for route/host resolution and HTML rewriting
const clientMeta = resolveSocialMeta({
  host: 'os.betterwaymortgages.ae',
  rawUrl: '/portal?ref=BW-REF-2026-9999',
  fallbackPublicUrl: 'https://os.betterwaymortgages.ae',
})
assert.equal(clientMeta.url, 'https://os.betterwaymortgages.ae/portal', 'Client ref must never leak into og:url')
assert.match(clientMeta.imageUrl, /^https:\/\/os\.betterwaymortgages\.ae\/brand\/og-client-portal\.jpg\?v=/)
assert.ok(!clientMeta.title.includes('BW-REF-2026-9999'))

const hubMeta = resolveSocialMeta({
  host: 'hub.betterwaymortgages.ae',
  rawUrl: '/',
  fallbackPublicUrl: 'https://os.betterwaymortgages.ae',
})
assert.equal(hubMeta.url, 'https://hub.betterwaymortgages.ae/')
assert.match(hubMeta.imageUrl, /^https:\/\/hub\.betterwaymortgages\.ae\/brand\/og-partner-hub\.jpg\?v=/)
assert.match(hubMeta.title, /BetterHub/i)

const sampleHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
const rewritten = applySocialMetaToHtml(sampleHtml, clientMeta)
assert.equal((rewritten.match(/property="og:image"/g) || []).length, 1, 'Must have exactly one og:image tag')
assert.ok(rewritten.includes('property="og:image:secure_url"'))
assert.ok(rewritten.includes('property="og:image:width" content="1200"'))
assert.ok(rewritten.includes('property="og:image:height" content="630"'))
assert.ok(rewritten.includes('name="twitter:card" content="summary_large_image"'))

// 4. End-to-end Fastify inject checks simulating WhatsApp crawler (WhatsApp/2.x)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-social-meta-'))
const db = openDatabase(path.join(tmpDir, 'social.db'))
runInDb(db, () => syncSchema())
const app = await buildApp(db)

try {
  // Client Portal link shared on WhatsApp (including ?ref=...)
  const portalRes = await app.inject({
    method: 'GET',
    url: '/portal?ref=BW-REF-2026-1234',
    headers: {
      host: 'os.betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(portalRes.statusCode, 200)
  assert.match(String(portalRes.headers['content-type'] || ''), /text\/html/i)
  assert.match(String(portalRes.headers['vary'] || ''), /Host/i)
  assert.ok(
    portalRes.body.includes('property="og:image" content="https://os.betterwaymortgages.ae/brand/og-client-portal.jpg'),
    'Client Portal HTML must expose absolute og:image for og-client-portal.jpg',
  )
  assert.ok(portalRes.body.includes('property="og:url" content="https://os.betterwaymortgages.ae/portal"'))
  assert.ok(!portalRes.body.includes('BW-REF-2026-1234'), 'Client ref query must never be echoed into HTML meta tags')

  // Partner Hub on hub.betterwaymortgages.ae
  const hubRes = await app.inject({
    method: 'GET',
    url: '/',
    headers: {
      host: 'hub.betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(hubRes.statusCode, 200)
  assert.ok(
    hubRes.body.includes('property="og:image" content="https://hub.betterwaymortgages.ae/brand/og-partner-hub.jpg'),
    'Partner Hub host must expose absolute og:image for og-partner-hub.jpg',
  )
  assert.ok(hubRes.body.includes('BetterHub'))

  // Partner Portal path on os.betterwaymortgages.ae
  const partnerPathRes = await app.inject({
    method: 'GET',
    url: '/partner-portal',
    headers: {
      host: 'os.betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(partnerPathRes.statusCode, 200)
  assert.ok(
    partnerPathRes.body.includes('property="og:image" content="https://os.betterwaymortgages.ae/brand/og-partner-hub.jpg'),
  )

  // Cloudflare Worker proxied betterwaymortgages.ae/portal passes X-Forwarded-Host
  const proxiedPortalRes = await app.inject({
    method: 'GET',
    url: '/portal/login',
    headers: {
      host: 'betterway-os.a.run.app',
      'x-forwarded-host': 'betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(proxiedPortalRes.statusCode, 200)
  assert.ok(
    proxiedPortalRes.body.includes('property="og:image" content="https://betterwaymortgages.ae/brand/og-client-portal.jpg'),
    'Proxied betterwaymortgages.ae/portal must serve absolute client portal OG image on betterwaymortgages.ae',
  )

  // Betterway Hub client door (?for=client) shows the Client Portal card
  const hubClientRes = await app.inject({
    method: 'GET',
    url: '/?for=client',
    headers: {
      host: 'betterway-os.a.run.app',
      'x-forwarded-host': 'hub.betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(hubClientRes.statusCode, 200)
  assert.ok(
    hubClientRes.body.includes('property="og:image" content="https://hub.betterwaymortgages.ae/brand/og-client-portal.jpg'),
    'Hub ?for=client door must serve client portal OG image',
  )

  // Public OG image itself must return 200 image/jpeg with cross-origin CORP
  const imgRes = await app.inject({
    method: 'GET',
    url: '/brand/og-client-portal.jpg?v=20261221',
    headers: {
      host: 'os.betterwaymortgages.ae',
      'user-agent': 'WhatsApp/2.23.20.0',
    },
  })
  assert.equal(imgRes.statusCode, 200)
  assert.match(String(imgRes.headers['content-type'] || ''), /image\/jpeg/i)
  assert.equal(imgRes.headers['cross-origin-resource-policy'], 'cross-origin')

  // Non-brand routes retain strict same-origin CORP
  const healthRes = await app.inject({ method: 'GET', url: '/api/health' })
  assert.equal(healthRes.statusCode, 200)
  assert.equal(healthRes.headers['cross-origin-resource-policy'], 'same-origin')

  console.log('PASS: social-meta-previews verified (WhatsApp OG cards, host isolation, CORP headers).')
} finally {
  await app.close()
  db.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
