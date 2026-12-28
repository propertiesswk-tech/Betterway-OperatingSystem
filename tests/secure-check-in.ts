// Tries to cheat the check-in and the visits: somebody else's phone, an old photo, an invented place, a used code, a
// poster picture at home, an address written into the request, checking out without coming, approving oneself. Each
// must be refused or wait for a manager, and the honest way must still work.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySecure2026!'
process.env.BW_SESSION_SECRET = 'bw-secure-check-in-session-secret-2026'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-secure-check-in-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp } = await import('../src/server/app')
const { config } = await import('../src/server/config')
const { closeForgottenVisits } = await import('../src/server/domain/field-visits')
const { forgetOldEvidence } = await import('../src/server/domain/check-in')
const { headOffice, networkOf, officeNetworks } = await import('../src/server/domain/office-place')
const { attendanceMonth } = await import('../src/server/domain/attendance-month')
const { attendanceFor } = await import('../src/server/routes/staff-day')
const { addDays, todayStr } = await import('../src/server/util')
const { OFFICE, testPhone, testPhoto } = await import('./check-in-kit')

setLocalStorageRootForTests(path.join(dir, 'uploads'))
const db = isPg ? openPg(`bw_test_sci_${Date.now().toString(36)}`) : openDatabase(path.join(dir, 'a.db'))
const HOME = { latitude: 25.1, longitude: 55.17 }
const IN = '/api/v1/attendance/checkin'

try {
  await runInDb(db, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()
    const signIn = async (name: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: `${name}@betterwaymortgages.ae`, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, res.body)
      return { id: Number(res.json().user.id), headers: { authorization: `Bearer ${res.json().token}`, 'x-bw-client': 'native' } }
    }
    const [owner, admin, manager, ops, hr, advisor1, advisor2, marketing] = await Promise.all(['warda', 'admin', 'manager', 'operations', 'hr', 'advisor1', 'advisor2', 'marketing'].map(signIn)) as any
    const today = todayStr()
    const get = async (who: any, url: string) => app.inject({ method: 'GET', url, headers: who.headers })
    const code = async () => (await get(admin, '/api/reception-qr/token')).json().token as string
    const events = (id: number) => q.all<any>(`SELECT * FROM attendance_events WHERE user_id = ? ORDER BY id`, id)
    const onSheet = (id: number) => q.val<number>(`SELECT COUNT(*) FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE e.user_id = ? AND a.att_date = ? AND a.deleted_at IS NULL`, id, today) ?? 0
    const fresh = (id: number) => {
      q.run(`DELETE FROM attendance WHERE employee_id IN (SELECT id FROM employees WHERE user_id = ?)`, id)
      q.run(`DELETE FROM attendance_events WHERE user_id = ?`, id)
      q.run(`DELETE FROM field_sessions WHERE user_id = ?`, id)
    }
    const waits = (res: any, reason: RegExp) => {
      assert.ok(res.statusCode < 300, res.body)
      assert.equal(res.json().waiting, true, `should wait: ${res.body}`)
      assert.match(res.json().reasons.join(' | '), reason)
    }
    const refused = (res: any, status: number, message: RegExp) => {
      assert.equal(res.statusCode, status, res.body)
      assert.match(res.json().error, message)
    }

    // ---- The honest way: own phone, live photo, exact place and the code on the screen ----
    const phone1 = await testPhone(app, advisor1.headers)
    const first = await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()) })
    assert.equal(first.statusCode, 201, first.body)
    assert.equal(first.json().waiting, false, first.body)
    assert.equal(onSheet(advisor1.id), 1, 'it is on the attendance sheet at once')
    assert.equal(events(advisor1.id)[0].proof, 'Reception code and location')

    // ---- The photo ----
    fresh(advisor1.id)
    const before = await phone1.proof()
    const usedPhoto = before.photo as string
    assert.equal((await phone1.post(IN, { qrToken: await code(), ...before })).json().waiting, false)
    fresh(advisor1.id)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(OFFICE, usedPhoto)) }), 400, /used before/)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), photoToken: before.photoToken }), 409, /used already/)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(OFFICE, testPhoto('dark'))) }), 400, /too dark/)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(OFFICE, testPhoto('blank'))) }), 400, /Nothing can be seen/)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(OFFICE, Buffer.from('no picture'.repeat(200)).toString('base64'))) }), 400, /could not be read/)
    const old = await phone1.proof()
    const realNow = Date.now
    Date.now = () => realNow() + 6 * 60_000
    refused(await phone1.post(IN, { action: 'gps_checkin', ...old }), 400, /older than five minutes/)
    Date.now = realNow
    const phone2 = await testPhone(app, advisor2.headers)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), photoToken: (await phone2.proof()).photoToken }), 400, /does not fit/)
    waits(await phone1.post(IN, { qrToken: await code(), ...OFFICE, accuracy_m: 9, mocked: false }), /No live photo/)
    assert.equal(onSheet(advisor1.id), 0, 'a check-in that waits is not on the sheet')
    fresh(advisor1.id)
    // The same picture saved again (another file, the same look) is noticed.
    const { createCanvas, loadImage } = await import('@napi-rs/canvas')
    const again = createCanvas(480, 640)
    again.getContext('2d').drawImage(await loadImage(Buffer.from(usedPhoto, 'base64')), 0, 0)
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(OFFICE, again.toBuffer('image/jpeg', 70).toString('base64'))) }), /looks the same/)
    fresh(advisor1.id)

    // ---- The phone ----
    const lent = await testPhone(app, advisor2.headers, phone1.key)
    refused(await lent.post(IN, { qrToken: await code(), ...(await lent.proof()) }), 403, /belongs to/)
    const other = await testPhone(app, advisor1.headers)
    waits(await other.post(IN, { qrToken: await code(), ...(await other.proof()) }), /New phone: Test phone, in the app/)
    // The colleague cannot use that new phone on the same day either.
    const passed = await testPhone(app, advisor2.headers, other.key)
    refused(await passed.post(IN, { qrToken: await code(), ...(await passed.proof()) }), 403, /checked in with this phone today/)
    fresh(advisor1.id)
    const noKey = { ...phone1, headers: { ...advisor1.headers } }
    waits(await app.inject({ method: 'POST', url: IN, headers: noKey.headers, payload: { qrToken: await code(), ...(await phone1.proof()) } }), /phone is not known/)
    fresh(advisor1.id)

    // ---- The place ----
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof(HOME)) }), 400, /km from the office/)
    refused(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), mocked: true }), 422, /changes your location/)
    assert.ok(q.val(`SELECT id FROM notifications WHERE user_id = ? AND title LIKE '%invented location%'`, owner.id), 'the Owners hear about it')
    assert.equal(events(advisor1.id).length, 0, 'nothing was recorded')
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), latitude: undefined, longitude: undefined }), /location was not shared/)
    fresh(advisor1.id)
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), accuracy_m: 900 }), /only known to about 900 m/)
    fresh(advisor1.id)
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()), mocked: undefined }), /did not say whether the location is real/)
    fresh(advisor1.id)
    waits(await phone1.post(IN, { qrToken: 'https://os.betterwaymortgages.ae/reception-qr?poster=1', ...(await phone1.proof()) }), /no code from the reception screen/)
    fresh(advisor1.id)
    waits(await phone1.post(IN, { action: 'gps_checkin', ...(await phone1.proof()) }), /Location only/)
    fresh(advisor1.id)
    // A browser cannot say whether a location is invented, and it cannot pass for the app.
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()) }, { headers: { ...phone1.headers, 'sec-fetch-mode': 'cors', origin: 'https://os.betterwaymortgages.ae' } }), /Sent from a browser/)
    fresh(advisor1.id)

    // ---- The code ----
    const one = await code()
    assert.equal((await phone1.post(IN, { qrToken: one, ...(await phone1.proof()) })).statusCode, 201)
    assert.equal((await phone1.post(IN, { qrToken: one, ...(await phone1.proof()) })).statusCode, 200, 'two taps are one check-in')
    assert.equal(events(advisor1.id).length, 1)
    q.run(`UPDATE attendance_events SET check_in_at = ? WHERE user_id = ?`, new Date(Date.now() - 10 * 60_000).toISOString(), advisor1.id)
    refused(await phone1.post(IN, { qrToken: one, ...(await phone1.proof()) }), 409, /used this code already/)
    const late = await code()
    Date.now = () => realNow() + 45_000
    refused(await phone2.post(IN, { qrToken: late, ...OFFICE, accuracy_m: 9, mocked: false }), 400, /expired/)
    Date.now = realNow
    refused(await phone2.post(IN, { qrToken: `${Math.floor(Date.now() / 20_000)}.abcdef.${'0'.repeat(24)}` }), 400, /not a valid reception code/)

    // ---- The badge ----
    const badge = async (who: any) => (await get(who, '/api/v1/attendance/qr-terminal')).json().badgeCode as string
    refused(await phone2.post(IN, { qrToken: await badge(advisor2) }), 403, /Show your badge at reception/)
    const adminPhone = await testPhone(app, admin.headers)
    refused(await adminPhone.post(IN, { qrToken: await badge(admin) }), 403, /Somebody else at reception/)
    const picture = await badge(advisor2)
    Date.now = () => realNow() + 130_000
    refused(await adminPhone.post(IN, { qrToken: picture }), 400, /expired/)
    Date.now = realNow
    const scanned = await adminPhone.post(IN, { qrToken: await badge(advisor2) })
    assert.equal(scanned.json().waiting, false, scanned.body)
    assert.match(events(advisor2.id)[0].proof, /Badge scanned at reception by/)
    fresh(advisor2.id)

    // ---- The office internet: only what the server sees, and only added from inside the office ----
    const LINE = { remoteAddress: '11.22.33.44' }
    refused(await phone2.post(IN, { action: 'wifi_checkin', localIp: '10.255.254.44', ...(await phone2.proof()) }, LINE), 400, /not on the office internet/)
    refused(await app.inject({ method: 'POST', url: '/api/v1/attendance/office-network', headers: advisor2.headers, payload: OFFICE, ...LINE }), 403, /Only the Owners/)
    refused(await app.inject({ method: 'POST', url: '/api/v1/attendance/office-network', headers: admin.headers, payload: HOME, ...LINE }), 400, /from the office/)
    refused(await app.inject({ method: 'POST', url: '/api/v1/attendance/office-network', headers: admin.headers, payload: { address: '12.34.56.77', ...OFFICE }, ...LINE }), 400, /from a phone or computer in the office/)
    const added = await app.inject({ method: 'POST', url: '/api/v1/attendance/office-network', headers: admin.headers, payload: OFFICE, ...LINE })
    assert.deepEqual(added.json().known, ['11.22.33.44'], added.body)
    assert.ok(q.val(`SELECT id FROM notifications WHERE user_id = ? AND title LIKE '%office internet%'`, owner.id))
    const wifi = await phone2.post(IN, { action: 'wifi_checkin', ...(await phone2.proof()) }, LINE)
    assert.equal(wifi.json().waiting, false, wifi.body)
    fresh(advisor2.id)
    // On the office internet but the phone is at home: a tunnel. It waits.
    waits(await phone2.post(IN, { action: 'wifi_checkin', ...(await phone2.proof(HOME)) }, LINE), /km from the office, although/)
    fresh(advisor2.id)
    // An iPhone in the browser counts at the office too: the server sees the line itself.
    const page = await phone2.post(IN, { action: 'wifi_checkin', ...(await phone2.proof()) }, { ...LINE, headers: { ...advisor2.headers, 'x-bw-client': 'web', 'sec-fetch-mode': 'cors' }, cookies: { bw_phone: phone2.key } })
    assert.equal(page.json().waiting, false, page.body)
    fresh(advisor2.id)

    // ---- On the office internet no photo is asked, and everything else still holds ----
    const WIFI = { action: 'wifi_checkin' }
    const plain = async (phone = phone2, at = OFFICE) => ({ ...(await phone.proof(at)), photo: undefined, photoToken: undefined })
    const noPhoto = await phone2.post(IN, { ...WIFI, ...(await plain()) }, LINE)
    assert.equal(noPhoto.json().waiting, false, noPhoto.body)
    assert.equal(events(advisor2.id)[0].proof, 'Office internet')
    assert.equal(onSheet(advisor2.id), 1)
    fresh(advisor2.id)
    refused(await phone2.post(IN, { ...WIFI, ...(await plain()) }), 400, /not on the office internet/)
    waits(await phone2.post(IN, { action: 'gps_checkin', ...(await plain()) }), /No live photo/)
    fresh(advisor2.id)
    waits(await phone2.post(IN, { ...WIFI, ...(await plain(phone2, HOME)) }, LINE), /km from the office, although/)
    fresh(advisor2.id)
    waits(await phone2.post(IN, { ...WIFI }, LINE), /location was not shared/)
    fresh(advisor2.id)
    refused(await phone2.post(IN, { ...WIFI, ...(await plain()), mocked: true }, LINE), 422, /changes your location/)
    refused(await phone2.post(IN, { action: 'field_checkin', reason: 'Bank meeting', place: 'Emirates NBD, Al Barsha', ...(await plain()) }, LINE), 400, /Take the photo first/)
    refused(await lent.post(IN, { ...WIFI, ...(await plain(lent)) }, LINE), 403, /belongs to/)
    waits(await (await testPhone(app, advisor2.headers)).post(IN, { ...WIFI, ...(await plain()) }, LINE), /New phone/)
    fresh(advisor2.id)
    // An app from before the phone keys. It counts for somebody without a known phone; for others it is not that phone.
    const app415 = (build = '68') => ({ ...LINE, headers: { ...advisor2.headers, 'x-bw-client': 'native', 'x-bw-app-build': build } })
    const oldPunch = { ...WIFI, localIp: '10.255.254.44', ...OFFICE, accuracy_m: 15 }
    waits(await phone2.post(IN, oldPunch, app415()), /phone is not known/)
    fresh(advisor2.id)
    q.run(`DELETE FROM staff_devices WHERE user_id = ?`, advisor2.id)
    waits(await phone2.post(IN, oldPunch, app415('70')), /phone is not known/)
    fresh(advisor2.id)
    waits(await phone2.post(IN, { ...oldPunch, action: 'gps_checkin' }, { headers: app415().headers }), /phone is not known/)
    fresh(advisor2.id)
    waits(await phone2.post(IN, oldPunch, { ...LINE, headers: { ...app415().headers, 'sec-fetch-mode': 'cors' } }), /browser is not known/)
    fresh(advisor2.id)
    const older = await phone2.post(IN, oldPunch, app415())
    assert.equal(older.json().waiting, false, older.body)
    assert.equal(events(advisor2.id)[0].proof, 'Office internet, with an older app')
    fresh(advisor2.id)

    // ---- The office gets a new internet address: the next Owner or Office Admin who checks in there teaches it ----
    const NEW = { remoteAddress: '11.22.33.55' }
    const ROUTER = { network: { wifi: true, ip: '10.255.254.31' } }
    const known = () => officeNetworks()
    assert.match(headOffice().wifi_ssid, /Betterway_Mortgage or Betterway_Guest/, 'both office networks are named')
    fresh(admin.id)
    // A colleague cannot teach it, also not with the right words: at home every hotspot can look like the office.
    waits(await phone2.post(IN, { action: 'gps_checkin', ...ROUTER, ...(await phone2.proof()) }, NEW), /not on the office internet/)
    assert.deepEqual(known(), ['11.22.33.44'])
    assert.ok(q.val(`SELECT id FROM notifications WHERE user_id = ? AND title = 'The office internet is not known'`, admin.id), 'the people who can save it are told')
    fresh(advisor2.id)
    const teach = async (what: string, more: object, line: object = NEW, phone = adminPhone) => {
      fresh(admin.id)
      const res = await phone.post(IN, { action: 'gps_checkin', ...ROUTER, ...(await phone.proof()), ...more }, line)
      assert.deepEqual(known(), ['11.22.33.44'], `${what}: ${res.body}`)
    }
    await teach('on mobile data', { network: { wifi: false } })
    await teach('on another router', { network: { wifi: true, ip: '192.168.1.31' } })
    await teach('an address that only looks like it', { network: { wifi: true, ip: '10.255.254.31.example.com' } })
    await teach('an older app', { network: undefined })
    await teach('at home', HOME)
    await teach('an app that invents the location', { mocked: true })
    await teach('a phone that does not say whether the location is real', { mocked: undefined })
    await teach('a rough location', { accuracy_m: 900 })
    await teach('a browser that says it is the app', {}, { ...NEW, headers: { ...adminPhone.headers, 'sec-fetch-mode': 'cors' } })
    await teach('a second phone nobody has accepted', {}, NEW, await testPhone(app, admin.headers))
    fresh(admin.id)
    q.run(`DELETE FROM notifications WHERE user_id = ?`, owner.id)
    const taught = await adminPhone.post(IN, { action: 'gps_checkin', ...ROUTER, ...(await adminPhone.proof()) }, NEW)
    assert.equal(taught.json().waiting, false, taught.body)
    assert.deepEqual(known(), ['11.22.33.44', '11.22.33.55'])
    assert.ok(q.val(`SELECT id FROM notifications WHERE user_id = ? AND title = 'The office internet was changed'`, owner.id), 'the Owners are told')
    const after = await phone2.post(IN, { action: 'wifi_checkin', ...(await phone2.proof()) }, NEW)
    assert.equal(after.json().waiting, false, 'colleagues count at once on the new address')
    fresh(advisor2.id)
    fresh(admin.id)

    // The address is never taken from a header the sender wrote.
    const cfg = config as { trustProxy: boolean; behindCloudflare: boolean }
    const seen = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: IN, headers: { ...advisor2.headers, ...headers }, remoteAddress: '169.254.1.1' })).json().onOfficeWifiIp
    cfg.trustProxy = true
    cfg.behindCloudflare = true
    assert.equal(await seen({ 'x-forwarded-for': '11.22.33.44, 12.34.56.78', 'cf-connecting-ip': '11.22.33.44' }), false, 'sent around Cloudflare with an invented header')
    assert.equal(await seen({ 'x-forwarded-for': '12.34.56.78', 'cloudfront-viewer-address': '11.22.33.44:443' }), false)
    assert.equal(await seen({ 'x-forwarded-for': '11.22.33.44, 104.16.5.5', 'cf-connecting-ip': '12.34.56.78' }), false, 'through Cloudflare from elsewhere')
    assert.equal(await seen({ 'x-forwarded-for': '12.34.56.78, 104.16.5.5', 'cf-connecting-ip': '11.22.33.44' }), true, 'through Cloudflare from the office')
    assert.equal(await seen({ 'x-forwarded-for': '11.22.33.44' }), true, 'straight from the office')
    cfg.trustProxy = false
    cfg.behindCloudflare = false
    assert.equal(networkOf('2001:db8:1:2:aaaa::1'), networkOf('2001:0db8:0001:0002:bbbb:1:2:3'), 'one IPv6 line, whatever the phone')
    assert.notEqual(networkOf('2001:db8:1:2::1'), networkOf('2001:db8:1:3::1'))

    // ---- Outside the office: always looked at by somebody ----
    const outside = { action: 'field_checkin', reason: 'Bank meeting', place: 'Emirates NBD, Al Barsha' }
    refused(await phone1.post(IN, { ...outside, place: 'x', ...(await phone1.proof(HOME)) }), 400, /building and the area/)
    refused(await phone1.post(IN, { ...outside, reason: 'Sleeping', ...(await phone1.proof(HOME)) }), 400, /Choose why/)
    fresh(advisor1.id)
    refused(await phone1.post(IN, { ...outside, ...HOME, accuracy_m: 10, mocked: false }), 400, /photo first/)
    refused(await phone1.post(IN, { ...outside, ...(await phone1.proof()), latitude: undefined, longitude: undefined }), 400, /Switch on the location/)
    const field = await phone1.post(IN, { ...outside, ...(await phone1.proof(HOME)) })
    waits(field, /outside the office/)
    assert.equal(attendanceFor(advisor1.id, today).status, 'Waiting for approval')
    const emp1 = q.val<number>(`SELECT id FROM employees WHERE user_id = ?`, advisor1.id)!
    const cell = () => attendanceMonth(today.slice(0, 7), { employeeIds: new Set([emp1]) })[0]!.days.find(d => d.date === today)!
    assert.equal(cell().code, 'W')
    assert.equal((await get(advisor1, IN)).json().mine.state, 'waiting')

    // ---- Who decides ----
    const waiting = events(advisor1.id)[0]
    const url = `/api/v1/attendance/approvals/${waiting.id}`
    const decide = (who: any, payload: object, at = url) => app.inject({ method: 'POST', url: at, headers: who.headers, payload })
    assert.equal((await decide(advisor1, { approve: true })).statusCode, 403, 'not oneself')
    assert.equal((await decide(advisor2, { approve: true })).statusCode, 404, 'not a colleague')
    assert.equal((await get(advisor2, '/api/v1/attendance/approvals')).statusCode, 403)
    const board = (await get(hr, '/api/v1/attendance/approvals')).json()
    assert.ok(board.checkIns.waiting.some((c: any) => c.id === waiting.id && c.canDecide && c.photoUrl), JSON.stringify(board.checkIns.waiting))
    const photoUrl = board.checkIns.waiting.find((c: any) => c.id === waiting.id).photoUrl
    assert.equal((await get(hr, photoUrl)).headers['content-type'], 'image/jpeg')
    assert.equal((await get(advisor1, photoUrl)).statusCode, 200, 'their own photo')
    assert.equal((await get(advisor2, photoUrl)).statusCode, 404, 'nobody else sees it')
    refused(await decide(hr, { approve: false }), 400, /Write the reason/)
    assert.equal((await decide(hr, { approve: false, note: 'The bank says nobody came' })).statusCode, 200)
    assert.equal(onSheet(advisor1.id), 0)
    assert.equal((await get(advisor1, IN)).json().mine.state, 'refused')
    assert.equal((await get(advisor1, IN)).json().checkedInToday, false, 'they can check in again')
    const ok = await decide(owner, { approve: true, timeAgreed: true, note: 'I sent them' })
    assert.equal(ok.statusCode, 200, ok.body)
    assert.equal(onSheet(advisor1.id), 1)
    assert.ok(['F', 'O'].includes(cell().code), cell().code)
    // HR cannot approve or correct their own.
    const hrPhone = await testPhone(app, hr.headers)
    await hrPhone.post(IN, { ...outside, ...(await hrPhone.proof(HOME)) })
    const hrEvent = events(hr.id)[0]
    refused(await decide(hr, { approve: true }, `/api/v1/attendance/approvals/${hrEvent.id}`), 403, /Somebody else decides/)
    refused(await app.inject({ method: 'POST', url: '/api/v1/attendance/month/mark', headers: hr.headers, payload: { date: today, employeeId: q.val(`SELECT id FROM employees WHERE user_id = ?`, hr.id), status: 'Present' } }), 403, /Somebody else corrects/)
    // The records themselves are closed to the general screens, for everybody.
    for (const [entity, id] of [['attendance_events', hrEvent.id], ['attendance', q.val(`SELECT id FROM attendance LIMIT 1`)]] as const) {
      const r = await app.inject({ method: 'PUT', url: `/api/e/${entity}/${id}`, headers: hr.headers, payload: { review_status: 'Approved', status: 'Present' } })
      assert.ok([403, 404].includes(r.statusCode), `${entity}: ${r.statusCode} ${r.body}`)
      assert.ok([403, 404].includes((await app.inject({ method: 'POST', url: `/api/e/${entity}`, headers: hr.headers, payload: { employee_id: emp1, att_date: today, work_date: today } })).statusCode))
    }
    assert.equal(events(hr.id)[0].review_status, 'Waiting for approval')

    // A new phone, approved: it becomes the person's own and the old one has to be accepted again.
    fresh(advisor1.id)
    await other.post(IN, { qrToken: await code(), ...(await other.proof()) })
    const withNew = events(advisor1.id)[0]
    assert.equal((await decide(owner, { approve: true, acceptPhone: true }, `/api/v1/attendance/approvals/${withNew.id}`)).statusCode, 200)
    fresh(advisor1.id)
    assert.equal((await other.post(IN, { qrToken: await code(), ...(await other.proof()) })).json().waiting, false)
    fresh(advisor1.id)
    waits(await phone1.post(IN, { qrToken: await code(), ...(await phone1.proof()) }), /New phone/)

    // ---- Going home without having come: written down, never a paid day ----
    const mPhone = await testPhone(app, marketing.headers)
    const out = await mPhone.post(IN, { action: 'checkout' })
    assert.equal(out.statusCode, 200)
    assert.match(out.json().note, /did not check in/)
    assert.equal(onSheet(marketing.id), 0, 'leaving is not proof of having worked')
    assert.ok((await get(owner, '/api/v1/attendance/approvals')).json().checkIns.left.some((l: any) => l.userId === marketing.id && /without a check-in/.test(l.reasons.join())))

    // ---- Lateness follows the check-ins that count ----
    fresh(advisor2.id)
    await phone2.post(IN, { qrToken: await code(), ...(await phone2.proof()) })
    const a = events(advisor2.id)[0]
    q.run(`UPDATE attendance_events SET late_minutes = 0, check_in_at = ? WHERE id = ?`, `${today}T04:30:00.000Z`, a.id)
    await phone2.post(IN, { qrToken: await code(), ...(await phone2.proof()) })
    assert.equal(events(advisor2.id)[1].late_minutes, 0, 'back from a visit is not late again')
    q.run(`UPDATE attendance_events SET check_in_at = ? WHERE id = ?`, `${today}T08:30:00.000Z`, events(advisor2.id)[1].id)
    await decide(owner, { approve: false, note: 'A colleague was on the photo' }, `/api/v1/attendance/approvals/${a.id}`)
    assert.equal(q.val<string>(`SELECT check_in FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE e.user_id = ? AND a.deleted_at IS NULL`, advisor2.id)?.slice(11, 16), '12:30', 'the next check-in is the first one now')

    // ================================ visits ================================
    const V = '/api/field-gps'
    fresh(advisor2.id)
    q.run(`UPDATE attendance_events SET deleted_at = 'x' WHERE user_id = ?`, advisor2.id)
    const visit = { assigned_location: 'Emirates NBD, Al Barsha', purpose: 'Bank meeting' }
    const spot = async (at: object, more: object = {}) => {
      const { photo: _p, photoToken: _t, ...place } = await phone2.proof(at as never)
      return { ...place, ...more }
    }
    refused(await phone2.post(`${V}/start`, visit), 400, /Switch on the location/)
    refused(await phone2.post(`${V}/start`, { ...visit, ...(await spot(HOME, { accuracy_m: 4000 })) }), 400, /only known to about 4.0 km/)
    refused(await phone2.post(`${V}/start`, { ...visit, ...(await spot(HOME, { mocked: true })) }), 422, /changes your location/)
    const started = await phone2.post(`${V}/start`, { ...visit, ...(await spot(HOME)) })
    assert.equal(started.statusCode, 201, started.body)
    const vid = started.json().id
    refused(await phone2.post(`${V}/start`, { ...visit, ...(await spot(HOME)) }), 409, /Finish your visit/)
    refused(await phone2.post(`${V}/${vid}/arrive`, await spot(HOME)), 400, /photo first/)
    refused(await phone2.post(`${V}/${vid}/arrive`, await phone2.proof(HOME, usedPhoto)), 400, /used before/)
    assert.equal((await phone1.post(`${V}/${vid}/arrive`, await phone1.proof(HOME))).statusCode, 404, 'not somebody else’s visit')
    q.run(`UPDATE field_sessions SET last_location_at = ? WHERE id = ?`, new Date(Date.now() - 40 * 60_000).toISOString(), vid)
    assert.equal((await phone2.post(`${V}/${vid}/arrive`, await phone2.proof(HOME))).statusCode, 200)
    refused(await phone2.post(`${V}/${vid}/arrive`, await phone2.proof(HOME)), 409, /arrived already/)
    q.run(`UPDATE field_sessions SET arrived_at = ? WHERE id = ?`, new Date(Date.now() - 30 * 60_000).toISOString(), vid)
    assert.equal((await phone2.post(`${V}/${vid}/complete`, { outcome_notes: 'Offer agreed', ...(await spot(HOME)) })).statusCode, 200)
    const good = (await get(manager, `${V}/${vid}`)).json()
    assert.deepEqual([good.visit.state, good.visit.review, good.visit.reasons], ['finished', 'Normal', []], 'an honest visit needs nobody')
    assert.deepEqual(good.trail.map((p: any) => p.kind), ['start', 'arrived', 'end'])
    assert.ok(q.val(`SELECT id FROM location_access_logs WHERE field_session_id = ? AND accessed_by = ?`, vid, manager.id), 'looking at somebody’s way is written down')
    refused(await phone2.post(`${V}/${vid}/ping`, await spot(HOME)), 409, /finished already/)
    assert.equal((await get(advisor1, `${V}/${vid}`)).statusCode, 404)

    // A visit that does not fit together: no arrival, then suddenly 60 km away, finished without a location.
    const v2 = (await phone2.post(`${V}/start`, { ...visit, ...(await spot(HOME)) })).json().id
    assert.equal((await phone2.post(`${V}/${v2}/ping`, await spot({ latitude: 25.6, longitude: 55.6 }))).statusCode, 200)
    refused(await phone2.post(`${V}/${v2}/ping`, await spot(HOME, { mocked: true })), 422, /changes your location/)
    await phone2.post(`${V}/${v2}/complete`, { outcome_notes: 'Done' })
    const odd = (await get(owner, `${V}/${v2}`)).json().visit
    assert.equal(odd.review, 'Pending Human Review')
    for (const r of [/Impossible travel/, /invented location/, /without a location/, /No photo and no place/]) assert.match(odd.reasons.join(' | '), r)
    assert.ok((await get(owner, '/api/v1/attendance/approvals')).json().visits.waiting.some((v: any) => v.id === v2))
    const check = (who: any, payload: object) => app.inject({ method: 'POST', url: `${V}/${v2}/review`, headers: who.headers, payload })
    assert.equal((await check(advisor2, { answer: 'Verified' })).statusCode, 403)
    assert.equal((await check(advisor1, { answer: 'Verified' })).statusCode, 404)
    refused(await check(owner, { answer: 'Not accepted' }), 400, /Write the reason/)
    assert.equal((await check(owner, { answer: 'Not accepted', note: 'The bank says nobody came' })).json().visit.review, 'Not accepted')

    // The same typed-in place on several days, and an arrival at our own office.
    const typed = { latitude: 25.111111, longitude: 55.222222, accuracy_m: 5, mocked: false }
    for (const d of [2, 5]) q.run(`INSERT INTO field_sessions(user_id, duty_date, status, start_lat, start_lng, ended_at, created_at, updated_at) VALUES (?, ?, 'Completed (Off Duty)', ?, ?, 'x', 'x', 'x')`, advisor2.id, addDays(today, -d), String(typed.latitude), String(typed.longitude))
    q.run(`UPDATE field_sessions SET last_location_at = NULL WHERE user_id = ?`, advisor2.id)
    const v3 = (await phone2.post(`${V}/start`, { ...visit, ...typed })).json().id
    q.run(`UPDATE field_sessions SET last_location_at = ? WHERE id = ?`, new Date(Date.now() - 2 * 3_600_000).toISOString(), v3)
    await phone2.post(`${V}/${v3}/arrive`, await phone2.proof(OFFICE))
    const reasons = listOfReasons(v3)
    assert.match(reasons, /same location as on 2 earlier days/)
    assert.match(reasons, /our own office/)

    // Forgotten visits are closed by the system; a call for help is not, on the same day.
    q.run(`UPDATE field_sessions SET started_at = ? WHERE id = ?`, new Date(Date.now() - 13 * 3_600_000).toISOString(), v3)
    const sos = await app.inject({ method: 'POST', url: `${V}/sos`, headers: marketing.headers, payload: { reason: 'Accident' } })
    assert.equal(sos.statusCode, 200, `help needs no visit and no location: ${sos.body}`)
    closeForgottenVisits()
    assert.match(listOfReasons(v3), /the system closed it/)
    assert.equal(q.val(`SELECT status FROM field_sessions WHERE id = ?`, sos.json().id), 'SOS Emergency Active')
    closeForgottenVisits(new Date(Date.now() + 26 * 3_600_000))
    assert.equal(q.val(`SELECT status FROM field_sessions WHERE id = ?`, sos.json().id), 'Auto-Expired')
    assert.ok([403, 404].includes((await app.inject({ method: 'PUT', url: `/api/e/field_sessions/${v3}`, headers: hr.headers, payload: { review_status: 'Verified' } })).statusCode))

    // ---- After the promised time the photo and the places are gone, the times stay ----
    const kept = q.get<any>(`SELECT id, stored_name FROM checkin_photos WHERE visit_id = ?`, vid)!
    q.run(`UPDATE checkin_photos SET taken_at = '2026-01-01T00:00:00Z' WHERE id = ?`, kept.id)
    q.run(`UPDATE field_sessions SET duty_date = '2026-01-01' WHERE id = ?`, vid)
    assert.ok((await forgetOldEvidence()) >= 2)
    assert.equal((await get(owner, `/api/v1/attendance/photo/${kept.id}`)).statusCode, 404)
    const past = q.get<any>(`SELECT start_lat, arrive_lat, arrived_at FROM field_sessions WHERE id = ?`, vid)!
    assert.deepEqual([past.start_lat, past.arrive_lat], [null, null])
    assert.ok(past.arrived_at)
    void ops

    function listOfReasons(id: number): string {
      return String(q.val(`SELECT review_reasons FROM field_sessions WHERE id = ?`, id) ?? '')
    }
    await app.close()
  })
  console.log('SECURE CHECK-IN: photo, phone, place, code, badge, office internet, approvals and visits held against every trick.')
} finally {
  if (!isPg) fs.rmSync(dir, { recursive: true, force: true })
}
// On PostgreSQL the open connection would keep the process alive.
process.exit(0)
