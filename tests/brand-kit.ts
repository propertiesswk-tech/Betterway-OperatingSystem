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
const { setLocalStorageRootForTests, storage } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { hashPassword } = await import('../src/server/auth')
const { createRecord, getDef, SYSTEM_CTX } = await import('../src/server/engine')
const { DESIGNS, drawDesign } = await import('../src/server/brand/studio')
const { emailSignature } = await import('../src/server/routes/brand-kit')
const { forgetUnsavedPictures } = await import('../src/server/domain/card-designs')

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

    // ---- 5b. Details and photo of a card can be changed, and everything that shows them follows ----
    const send = (method: 'PUT' | 'POST' | 'DELETE', headers: Record<string, string>, url: string, payload?: object | Buffer, more = {}) => app.inject({ method, url, headers: { ...headers, ...more }, payload: payload as any })
    const hr = await login('hr@betterwaymortgages.ae')
    const owner = await login('warda@betterwaymortgages.ae')
    q.run(`UPDATE digital_cards SET active = 1, portrait_url = NULL WHERE slug = ?`, me.slug)
    const at = `/api/v1/brand-kit/${me.slug}`
    const cardOf = async (h: Record<string, string>, slug = me.slug) => (await get(h, '/api/v1/brand-kit')).json().people.find((p: any) => p.slug === slug)
    const myId = q.val<number>(`SELECT id FROM users WHERE email = 'advisor1@betterwaymortgages.ae'`)!
    q.run(`UPDATE employees SET phone = '' WHERE user_id = ?`, myId)
    assert.deepEqual([(await cardOf(advisor)).right, (await cardOf(hr)).right, (await cardOf(manager)).right], ['own', 'all', ''])

    // My own number, Arabic name and LinkedIn page; not my title, and not somebody else's card.
    const version = (await cardOf(advisor)).version
    const mineSaved = await send('PUT', advisor, at, { phone: '0501112233', nameAr: 'عمر', linkedin: 'linkedin.com/in/omar?x=1' })
    assert.equal(mineSaved.statusCode, 200, mineSaved.body)
    const now = await cardOf(advisor)
    assert.deepEqual([now.phone.replace(/\D/g, ''), now.nameAr, now.linkedin], ['971501112233', 'عمر', 'https://linkedin.com/in/omar'])
    assert.notEqual(now.version, version, 'the pictures get a new address')
    assert.equal(q.val<string>(`SELECT phone FROM users WHERE id = ?`, myId)!.replace(/\D/g, ''), '971501112233', 'the account follows')
    assert.equal(q.val<string>(`SELECT phone FROM employees WHERE user_id = ?`, myId)!.replace(/\D/g, ''), '971501112233', 'the staff file follows')
    assert.equal((await send('PUT', advisor, at, { title: 'Chief Executive' })).statusCode, 403)
    assert.equal((await send('PUT', advisor, at, { title: now.title, phone: now.phone })).json().changed, 0, 'the same words again are no change')
    for (const wrong of [{ phone: 'call me' }, { phone: '12' }, { linkedin: 'https://example.com/in/omar' }, { linkedin: 'javascript:alert(1)' }]) assert.equal((await send('PUT', advisor, at, wrong)).statusCode, 400, JSON.stringify(wrong))
    assert.equal((await send('PUT', manager, at, { phone: '+971501112244' })).statusCode, 403)
    assert.ok((await send('PUT', {}, at, { phone: '+971501112244' })).statusCode >= 401)

    // HR changes everything, the person is told, and an Owner's card stays with the Owners.
    assert.equal((await send('PUT', hr, at, { name: 'Omar New Name', title: 'Mortgage Specialist', email: 'omar.new@betterwaymortgages.ae' })).statusCode, 200)
    const u = q.get<Record<string, string>>(`SELECT name, designation, email FROM users WHERE id = ?`, myId)!
    assert.deepEqual([u.name, u.designation, u.email], ['Omar New Name', 'Mortgage Specialist', 'advisor1@betterwaymortgages.ae'], 'the sign-in address never changes from here')
    assert.match(q.val<string>(`SELECT body FROM notifications WHERE user_id = ? AND title = 'Your business card was changed' ORDER BY id DESC LIMIT 1`, myId) ?? '', /changed your name, job title and e-mail address/)
    assert.equal((await cardOf(advisor)).mine, true, 'it is still my card')
    assert.equal((await get({}, `/api/v1/public/card/${me.slug}`)).json().card.nameAr, 'عمر', 'the page behind the printed code keeps its address and shows the new details')
    const boss = (await get(owner, '/api/v1/brand-kit')).json().mine
    assert.equal((await send('PUT', hr, `/api/v1/brand-kit/${boss}`, { phone: '+971501112255' })).statusCode, 403)
    assert.equal((await send('PUT', owner, `/api/v1/brand-kit/${boss}`, { phone: '+971501112255' })).statusCode, 200)

    // The staff account changes too: the card follows.
    assert.equal((await app.inject({ method: 'PATCH', url: `/api/admin/users/${myId}`, headers: owner, payload: { phone: '+971 50 999 0000' } })).statusCode, 200)
    assert.equal((await cardOf(advisor)).phone.replace(/\D/g, ''), '971509990000')

    // A photo: made smaller, shown everywhere, and the old one is gone.
    const photo = (w: number, h: number, colour: string) => { const c = createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = colour; x.fillRect(0, 0, w, h); return c.toBuffer('image/jpeg') }
    const upload = (h: Record<string, string>, file: Buffer, to = at) => send('POST', h, `${to}/photo`, Buffer.concat([Buffer.from('--x\r\nContent-Disposition: form-data; name="file"; filename="me.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'), file, Buffer.from('\r\n--x--\r\n')]), { 'content-type': 'multipart/form-data; boundary=x' })
    const plain = (await get(advisor, `${at}/badge.png`)).rawPayload
    const put = await upload(advisor, photo(2400, 1800, '#C02020'))
    assert.equal(put.statusCode, 200, put.body)
    const first = put.json().photo as string
    assert.match(first, /^\/api\/v1\/public\/staff-photo\/[a-f0-9]{32}\.jpg$/)
    const kept = await get({}, first)
    assert.equal(kept.headers['content-type'], 'image/jpeg')
    const keptPicture = await loadImage(kept.rawPayload)
    assert.deepEqual([keptPicture.width, keptPicture.height], [1080, 810])
    assert.ok(!(await get(advisor, `${at}/badge.png`)).rawPayload.equals(plain), 'the badge shows the photo')
    assert.equal((await get({}, `/api/v1/public/card/${me.slug}`)).json().card.photo, first)
    assert.equal((await get(advisor, '/api/meta')).json().staffPhotos['advisor1@betterwaymortgages.ae'], first)
    assert.equal((await get(advisor, '/api/v1/bootstrap')).json().photos[myId], first, 'the app shows it next to the name')
    const second = (await upload(hr, photo(600, 600, '#2040C0'))).json().photo as string
    assert.notEqual(second, first)
    assert.equal((await get({}, first)).statusCode, 404, 'the replaced photo is deleted')
    assert.equal((await upload(manager, photo(600, 600, '#000000'))).statusCode, 403)
    assert.equal((await upload(advisor, photo(120, 120, '#000000'))).statusCode, 400, 'too small')
    assert.equal((await upload(advisor, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'))).statusCode, 400)
    assert.equal((await send('DELETE', advisor, `${at}/photo`)).statusCode, 200)
    assert.deepEqual([(await cardOf(advisor)).ownPhoto, (await get({}, second)).statusCode], [false, 404])

    // A photo that came with the system belongs to one person, not to everybody with the same first name.
    const { matchPortrait } = await import('../src/shared/portrait-match')
    const came = new Set(['sam-stone', 'maria-del-rio', 'ivan-petrov', 'ivan-ross'])
    const match = (name: string, email: string) => matchPortrait(name, `${email}@example.com`, came)
    assert.deepEqual(
      [match('Sam Stone', 'office'), match('Sam', 'sam'), match('Maria Rio', 'maria'), match('Maria R', 'maria'), match('María del Río', 'hr')],
      ['sam-stone', null, 'maria-del-rio', 'maria-del-rio', 'maria-del-rio'],
      'by name, or by the first name in the address (at least four letters)',
    )
    assert.deepEqual([match('Maria Hill', 'maria'), match('Ivan Hill', 'ivan'), match('Admin', 'admin')], [null, null, null], 'another family name is another person')

    // The same photo from any screen that shows a person: my own by `me`, others by HR and the Owners.
    const form = (file: Buffer) => Buffer.concat([Buffer.from('--x\r\nContent-Disposition: form-data; name="file"; filename="me.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'), file, Buffer.from('\r\n--x--\r\n')])
    const uploadTo = (h: Record<string, string>, url: string, file: Buffer) => send('POST', h, url, form(file), { 'content-type': 'multipart/form-data; boundary=x' })
    const face = (h: Record<string, string>, who: string | number) => get(h, `/api/v1/staff-photo/${who}`).then(r => r.json())
    const ownerId = q.val<number>(`SELECT id FROM users WHERE email = 'warda@betterwaymortgages.ae'`)!
    assert.deepEqual([(await face(advisor, 'me')).canChange, (await face(advisor, myId)).canChange, (await face(manager, myId)).canChange, (await face(hr, myId)).canChange, (await face(hr, ownerId)).canChange], [true, true, false, true, false])
    const square = await uploadTo(advisor, '/api/v1/staff-photo/me?square=1', photo(900, 1600, '#20A060'))
    assert.equal(square.statusCode, 200, square.body)
    const squared = await loadImage((await get({}, square.json().photo)).rawPayload)
    assert.deepEqual([squared.width, squared.height], [900, 900], 'the app sends the whole photo, the square is cut here')
    assert.equal((await cardOf(advisor)).photo, square.json().photo, 'the card has the same photo')
    assert.equal(q.val<string>(`SELECT photo_stored FROM users WHERE id = ?`, myId), square.json().photo)
    assert.equal((await uploadTo(manager, `/api/v1/staff-photo/${myId}`, photo(600, 600, '#000000'))).statusCode, 403)
    assert.equal((await uploadTo(hr, `/api/v1/staff-photo/${ownerId}`, photo(600, 600, '#000000'))).statusCode, 403)
    assert.ok((await uploadTo({}, '/api/v1/staff-photo/me', photo(600, 600, '#000000'))).statusCode >= 401)
    assert.equal((await get(hr, '/api/v1/staff-photo/999999')).statusCode, 404)
    assert.equal((await send('DELETE', hr, `/api/v1/staff-photo/${myId}`)).statusCode, 200)
    assert.equal((await face(advisor, 'me')).ownPhoto, false)

    // ---- 5c. Changes to a design are kept, and every place that shows it follows ----
    const design = async (h: Record<string, string>, id: string, edits: object | null, card = at) => send(edits ? 'PUT' : 'DELETE', h, `${card}/designs/${id}`, edits ? { edits } : undefined)
    const png = async (id: string, more = '', h = advisor) => (await get(h, `${at}/${id}.png?small=1${more}`)).rawPayload
    const edit = (e: object) => `&edit=${encodeURIComponent(JSON.stringify(e))}`
    const standard = await png('post')
    const oldVersion = (await cardOf(advisor)).version
    const mine = { headline: 'My own headline', subline: 'And my own line', show: { photo: true, email: false } }
    assert.ok(!(await png('post', edit(mine))).equals(standard), 'the editor shows the words while they are typed')
    assert.ok((await png('post')).equals(standard), 'nothing is kept until it is saved')
    const kept1 = await design(advisor, 'post', { ...mine, show: { ...mine.show, code: true } })
    assert.equal(kept1.statusCode, 200, kept1.body)
    assert.deepEqual(kept1.json().edits, mine, 'only what differs from the standard is kept')
    assert.deepEqual((await cardOf(manager)).edits, { post: mine }, 'everybody sees the same card')
    assert.notEqual((await cardOf(advisor)).version, oldVersion)
    assert.ok((await png('post')).equals(await png('post', edit(mine))))
    assert.ok(!(await png('post', '&headline=Typed%20in%20the%20older%20app')).equals(await png('post')), 'the older app still sends its words in the address')
    const read = async (more = '') => (await codeOf((await get(advisor, `${at}/post.png?look=light${more}`)).rawPayload)).text
    assert.ok((await read()).endsWith(`/card/${me.slug}`))
    assert.equal(await read(edit({ show: { code: false } })), '', 'the code can be taken off')
    const zipped = await JSZip.loadAsync((await get(advisor, `${at}/all.zip`)).rawPayload)
    assert.ok((await zipped.file('Light/Post.png')!.async('nodebuffer')).equals((await get(advisor, `${at}/post.png`)).rawPayload), 'the ZIP has the same picture')

    // The licence, the staff number and the photo of a badge are not up for change, and wrong input is refused.
    for (const [id, e] of [['badge', { show: { photo: false, staffNo: false } }], ['card-front', { headline: 'x' }], ['avatar', { line: 'x' }]] as const) assert.deepEqual((await design(advisor, id, e)).json().edits ?? {}, {}, id)
    for (const [id, e] of [['post', { headline: 'x'.repeat(91) }], ['card-front', { line: 'x'.repeat(51) }], ['flyer', { points: [['One', 'Two']] }], ['post', { picture: '../../secret.jpg' }], ['post', { picture: `${'a'.repeat(32)}.jpg` }], ['post', { at: 3 }]] as const) assert.equal((await design(advisor, id, e)).statusCode, 400, `${id} ${JSON.stringify(e).slice(0, 60)}`)
    assert.equal((await design(advisor, 'nothing', {})).statusCode, 404)
    assert.equal((await design(manager, 'post', { headline: 'Not mine' })).statusCode, 403)
    assert.equal((await design(hr, 'post', { headline: 'Not for HR' }, `/api/v1/brand-kit/${boss}`)).statusCode, 403)
    assert.ok((await design({}, 'post', { headline: 'x' })).statusCode >= 401)
    assert.equal((await get(advisor, `${at}/post.png?edit=broken`)).statusCode, 400)

    // HR writes a line for somebody: that person is told what changed.
    assert.equal((await design(hr, 'linkedin', { headline: 'Home loans, explained simply.' })).statusCode, 200)
    assert.match(q.val<string>(`SELECT body FROM notifications WHERE user_id = ? AND title = 'Your business card was changed' ORDER BY id DESC LIMIT 1`, myId) ?? '', /changed your LinkedIn banner\./)

    // An own picture belongs to one design of one card, and goes when it is replaced.
    const own1 = await uploadTo(advisor, `${at}/designs/post/picture`, photo(1600, 1200, '#A03050'))
    assert.equal(own1.statusCode, 200, own1.body)
    const picture1 = own1.json().picture as string
    const stored = (name: string) => storage.getObject(`card-pictures/${name}`).then(Boolean, () => false)
    assert.equal((await design(advisor, 'story', { picture: picture1 })).statusCode, 400, 'not for another design')
    assert.equal((await design(owner, 'post', { picture: picture1 }, `/api/v1/brand-kit/${boss}`)).statusCode, 400, 'nor another card')
    assert.deepEqual((await design(advisor, 'post', { picture: picture1, at: 0.2 })).json().edits, { picture: picture1, at: 0.2 })
    assert.ok(!(await png('post')).equals(standard))
    const picture2 = (await uploadTo(advisor, `${at}/designs/post/picture`, photo(1600, 1200, '#30A050'))).json().picture as string
    assert.deepEqual([await stored(picture1), await stored(picture2)], [true, true], 'the saved one stays while another is tried')
    q.run(`UPDATE card_designs SET updated_at = '2020-01-01T00:00:00.000Z' WHERE draft = ?`, picture2)
    await forgetUnsavedPictures()
    assert.deepEqual([await stored(picture1), await stored(picture2)], [true, false], 'one that was never saved goes after a day')
    assert.equal((await uploadTo(advisor, `${at}/designs/rates/picture`, photo(1600, 1200, '#30A050'))).statusCode, 400, 'the rates have no picture')
    assert.equal((await uploadTo(advisor, `${at}/designs/post/picture`, photo(300, 300, '#30A050'))).statusCode, 400, 'too small for a post')
    assert.equal((await uploadTo(manager, `${at}/designs/post/picture`, photo(1600, 1200, '#30A050'))).statusCode, 403)
    assert.deepEqual((await design(advisor, 'post', null)).json().edits, {})
    assert.equal(await stored(picture1), false)
    assert.ok((await png('post')).equals(standard), 'Betterway’s own design is back')

    // The signature: a line, the Arabic name, LinkedIn and the photo.
    const signature = async (more = '') => (await get(advisor, `${at}/signature${more}`)).json().html as string
    assert.ok(!/LinkedIn|signature-photo|عمر/.test(await signature()))
    await uploadTo(advisor, `${at}/photo`, photo(600, 600, '#2040C0'))
    assert.equal((await design(advisor, 'signature', { line: 'Speaks <b>Arabic</b>', show: { photo: true, nameAr: true, linkedin: true, address: false } })).statusCode, 200)
    const signed = await signature()
    assert.ok(signed.includes('Speaks &lt;b&gt;Arabic&lt;/b&gt;') && signed.includes('عمر') && signed.includes('https://linkedin.com/in/omar') && signed.includes('1193921') && !signed.includes('Office 603'))
    const round = await get({}, new URL(/src="([^"]*signature-photo[^"]*)"/.exec(signed)![1]!).pathname)
    assert.deepEqual([round.statusCode, round.headers['content-type'], round.headers['cross-origin-resource-policy']], [200, 'image/png', 'cross-origin'])
    assert.equal((await get({}, '/api/v1/public/signature-photo/no-such-person.png')).statusCode, 404)

    // A card for somebody without an account belongs to nobody else, also not to the person who added it.
    const added = await app.inject({ method: 'POST', url: '/api/digital-cards', headers: hr, payload: { full_name: 'Visiting Consultant', designation: 'Consultant', email: 'visiting@example.com', phone: '+971501239999' } })
    assert.ok(added.statusCode < 300, added.body)
    assert.equal(q.val<number>(`SELECT user_id FROM digital_cards WHERE email = 'visiting@example.com'`) ?? null, null)
    assert.notEqual((await cardOf(hr, (await get(hr, '/api/v1/brand-kit')).json().mine)).email, 'visiting@example.com')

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
    // Their words, picture and details stay too, and only for them.
    const hub = '/api/v1/partner-portal/designs'
    const hubPost = () => get(pa, `${hub}/post.png?small=1`).then(r => r.rawPayload)
    const fresh = await hubPost()
    assert.ok(!(await get(pa, hub)).json().designs.find((d: any) => d.id === 'post').parts.some((x: any) => x.id === 'photo'), 'a partner has no staff photo to show')
    assert.equal((await send('PUT', pa, `${hub}/contact`, { name: 'Lina of Test Realty', company: 'Test Realty', phone: '+971501230009', email: 'lina@example.com' })).statusCode, 200)
    const hubPicture = (await uploadTo(pa, `${hub}/post/picture`, photo(1200, 900, '#6040A0'))).json().picture
    assert.deepEqual((await send('PUT', pa, `${hub}/post`, { edits: { headline: 'Ask Lina', picture: hubPicture } })).json().edits, { headline: 'Ask Lina', picture: hubPicture })
    const after6 = (await get(pa, hub)).json()
    assert.deepEqual([after6.contact.name, after6.edits], ['Lina of Test Realty', { post: { headline: 'Ask Lina', picture: hubPicture } }])
    assert.ok(!(await hubPost()).equals(fresh))
    assert.equal((await send('PUT', pa, `${hub}/badge`, { edits: {} })).statusCode, 404)
    assert.equal((await send('PUT', pa, `${hub}/contact`, { name: '', company: '', phone: '', email: '' })).statusCode, 400)
    assert.equal((await send('PUT', {}, `${hub}/post`, { edits: {} })).statusCode, 401)
    assert.equal((await send('PUT', pa, `${at}/designs/post`, { edits: { headline: 'x' } })).statusCode >= 401, true, 'nor change a staff card')
    assert.deepEqual((await send('DELETE', pa, `${hub}/post`)).json().edits, {})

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
