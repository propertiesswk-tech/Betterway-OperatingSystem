/**
 * Business cards, badge, banners and posts: each one is drawn in both colours, its QR code opens the right page,
 * staff and partners get their own, and nobody else can open them. Also: an SOS from a visit reaches the managers.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayBrandKit2026!'
process.env.BW_SESSION_SECRET = 'bw-brand-kit-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-brand-kit-'))
const { createCanvas, loadImage } = await import('@napi-rs/canvas')
const jsQR = (await import('jsqr')).default as unknown as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null
const { PDFDocument } = await import('pdf-lib')
const JSZip = (await import('jszip')).default
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { hashPassword } = await import('../src/server/auth')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { DESIGNS, drawDesign } = await import('../src/server/brand/studio')
const { emailSignature } = await import('../src/server/routes/brand-kit')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_brand_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'brand.db'))

/** Reads the QR code of a picture, as a phone does. */
async function codeOf(png: Buffer): Promise<{ text: string; w: number; h: number }> {
  const img = await loadImage(png)
  const k = Math.min(1, 1400 / Math.max(img.width, img.height))
  const c = createCanvas(Math.round(img.width * k), Math.round(img.height * k))
  const x = c.getContext('2d')
  x.drawImage(img, 0, 0, c.width, c.height)
  return { text: jsQR(x.getImageData(0, 0, c.width, c.height).data as unknown as Uint8ClampedArray, c.width, c.height)?.data ?? '', w: img.width, h: img.height }
}

try {
  // ---- 1. Each design in both colours, with a code a phone can read ----
  const link = 'https://os.betterwaymortgages.ae/card/omar-example'
  const person = { name: 'Omar Example', title: 'Senior Mortgage Advisor', phone: '+971501234567', email: 'omar@example.com', staffNo: 'BW-007', link }
  const withCode = ['card-back', 'share', 'badge', 'post', 'rates', 'story', 'banner', 'flyer']
  await Promise.all(
    DESIGNS.flatMap(d => d.looks.map(async look => {
      const got = await codeOf(await drawDesign(d.id, { person, look }))
      assert.deepEqual([got.w, got.h], [d.w, d.h], `${d.id} ${look}: size`)
      if (withCode.includes(d.id)) assert.equal(got.text, link, `${d.id} ${look}: the QR code must open the person's page`)
    })),
  )
  // Very long names and words must fit, not break the drawing.
  const long = { ...person, name: 'Muhammad Abdulrahman Al Maktoum Bin Khalifa Al Example', title: 'Senior Mortgage Advisor and Regional Business Development Manager', email: 'muhammad.abdulrahman.almaktoum@betterwaymortgages.ae' }
  for (const id of ['card-back', 'badge', 'share']) assert.equal((await codeOf(await drawDesign(id, { person: long }))).text, link)
  assert.ok((await drawDesign('post', { person: { ...person, link: undefined }, headline: 'x'.repeat(90), subline: '' })).length > 10_000)

  // ---- 2. The signature is safe with any name ----
  const html = emailSignature({ ...person, name: '<img src=x onerror=alert(1)>' })
  assert.ok(!html.includes('<img src=x') && html.includes('&lt;img') && html.includes('1193921'))

  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const cookieOf = (res: { headers: Record<string, unknown> }, name = '') => ([] as string[]).concat((res.headers['set-cookie'] as string[]) ?? []).map(l => l.split(';')[0]).find(c => c.startsWith(name)) ?? ''
    const login = async (email: string) => ({ cookie: cookieOf(await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } }), `${COOKIE}=`), 'x-bw-client': 'web' })
    const get = (headers: Record<string, string>, url: string) => app.inject({ method: 'GET', url, headers })
    const advisor = await login('advisor1@betterwaymortgages.ae')
    const manager = await login('manager@betterwaymortgages.ae')

    // The logo of a signature opens inside another company's web mail; every other file stays closed to other sites.
    const logo = await app.inject({ method: 'GET', url: '/brand/logo-email.png' })
    assert.equal(logo.statusCode, 200)
    assert.equal(logo.headers['cross-origin-resource-policy'], 'cross-origin')

    // ---- 3. Everyone on the staff sees their own card first ----
    const kit = (await get(advisor, '/api/v1/brand-kit')).json()
    const me = kit.people.find((p: any) => p.mine)
    assert.equal(me.email, 'advisor1@betterwaymortgages.ae')
    assert.equal(kit.mine, me.slug)
    assert.equal(kit.canAdd, false)
    assert.equal(kit.designs.length, DESIGNS.length)
    const card = await get(advisor, `/api/v1/brand-kit/${me.slug}/card-back.png?look=dark`)
    assert.equal(card.headers['content-type'], 'image/png')
    assert.equal((await codeOf(card.rawPayload)).text, me.link)
    const open = await get({}, `/api/v1/public/card/${me.slug}`)
    assert.equal(open.json().card.email, me.email, 'the page behind the code is open to everyone')
    const small = await codeOf((await get(advisor, `/api/v1/brand-kit/${me.slug}/share.png?small=1`)).rawPayload)
    assert.ok(small.w < 1080, 'the preview is smaller')
    assert.match(String((await get(advisor, `/api/v1/brand-kit/${me.slug}/share.png?save=1`)).headers['content-disposition']), /^attachment; filename="betterway-share-/)
    assert.equal((await get(advisor, `/api/v1/brand-kit/${me.slug}/nothing.png`)).statusCode, 404)
    assert.equal((await get(advisor, '/api/v1/brand-kit/no-such-person/share.png')).statusCode, 404)
    assert.equal((await get({}, `/api/v1/brand-kit/${me.slug}/share.png`)).statusCode, 401)
    assert.equal((await get({}, '/api/v1/brand-kit')).statusCode, 401)

    // ---- 4. The print file has the real size: 85 x 55 mm, two sides ----
    const pdf = await PDFDocument.load((await get(advisor, `/api/v1/brand-kit/${me.slug}/print/card.pdf`)).rawPayload)
    assert.equal(pdf.getPageCount(), 2)
    assert.deepEqual(Object.values(pdf.getPage(0).getSize()).map(n => Math.round((n / 72) * 25.4)), [85, 55])
    assert.equal((await get(advisor, `/api/v1/brand-kit/${me.slug}/print/video.pdf`)).statusCode, 404)
    const zip = await JSZip.loadAsync((await get(advisor, `/api/v1/brand-kit/${me.slug}/all.zip`)).rawPayload)
    assert.equal(Object.values(zip.files).filter(f => !f.dir).length, DESIGNS.length * 2 + 4)

    // ---- 5. A new phone number shows at once; a switched-off card is closed; a stored path cannot leave the folder ----
    const before = card.rawPayload
    q.run(`UPDATE digital_cards SET phone = '+971509998877', portrait_url = '/../package.json' WHERE slug = ?`, me.slug)
    const after = await get(advisor, `/api/v1/brand-kit/${me.slug}/card-back.png?look=dark`)
    assert.ok(!after.rawPayload.equals(before))
    assert.equal((await get(advisor, `/api/v1/brand-kit/${me.slug}/badge.png`)).statusCode, 200)
    q.run(`UPDATE digital_cards SET active = 0 WHERE slug = ?`, me.slug)
    assert.equal((await get(advisor, `/api/v1/brand-kit/${me.slug}/share.png`)).statusCode, 404)
    assert.equal((await get(advisor, '/api/v1/brand-kit')).json().mine, null, 'a card that was switched off does not come back by itself')
    // An account without any card gets one.
    q.run(`DELETE FROM digital_cards WHERE lower(email) = 'manager@betterwaymortgages.ae'`)
    const again = (await get(manager, '/api/v1/brand-kit')).json()
    assert.equal(again.people.filter((p: any) => p.email === 'manager@betterwaymortgages.ae').length, 1)
    assert.ok(again.mine)

    // ---- 6. A partner gets the posts with their own name and client link, and no staff cards ----
    const partner = createRecord(getDef('partner_agencies'), { company_name: 'Test Realty', contact_name: 'Lina Agent', email: 'lina@example.com', phone: '+971501230000', partner_type: 'RERA Agent', status: 'Approved', portal_enabled: true, trade_license: 'T-1' }, SYSTEM_CTX)
    q.run(`UPDATE partner_agencies SET portal_password_hash = ?, status = 'Approved', portal_enabled = 1 WHERE id = ?`, hashPassword('PartnerPass2026!'), partner.id)
    const pa = { cookie: cookieOf(await app.inject({ method: 'POST', url: '/api/v1/partner-portal/auth', payload: { email: 'lina@example.com', password: 'PartnerPass2026!' } })) }
    const list = (await get(pa, '/api/v1/partner-portal/designs')).json().designs.map((d: any) => d.id)
    assert.ok(list.includes('post') && !list.includes('badge') && !list.includes('card-back'))
    const post = await codeOf((await get(pa, '/api/v1/partner-portal/designs/post.png?headline=My%20own%20words')).rawPayload)
    assert.match(post.text, /[?&]ref=/, 'the code carries the partner’s own link')
    assert.equal((await get(pa, '/api/v1/partner-portal/designs/badge.png')).statusCode, 404)
    assert.equal((await get({}, '/api/v1/partner-portal/designs')).statusCode, 401)
    assert.ok((await get(pa, '/api/v1/brand-kit')).statusCode >= 401, 'a partner cannot open the staff cards')

    // ---- 7. SOS on a visit: the managers and Owners are told at once ----
    const start = await app.inject({ method: 'POST', url: '/api/field-gps/start', headers: advisor, payload: { purpose: 'Client meeting', destinationLabel: 'Business Bay', lat: 25.18, lng: 55.27, accuracyM: 12 } })
    assert.equal(start.statusCode, 201, start.body)
    assert.equal((await app.inject({ method: 'POST', url: `/api/field-gps/${start.json().id}/sos`, headers: advisor, payload: { reason: 'Car accident' } })).statusCode, 200)
    const told = q.all<{ email: string; body: string }>(`SELECT u.email, n.body FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.title LIKE 'SOS:%'`)
    assert.ok(told.some(t => t.email === 'manager@betterwaymortgages.ae') && told.some(t => t.email === 'warda@betterwaymortgages.ae'), JSON.stringify(told))
    assert.ok(told.every(t => t.body.includes('Car accident')))
    await app.close()
  })
  console.log(`brand-kit: ${DESIGNS.length} designs in two colours, codes read, access and print sizes checked`)
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as any).dropSchema?.()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
