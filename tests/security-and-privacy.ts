/** Who may see and change what, and what may never leave the company: one check for each rule. */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwaySecurityPass2026!'
process.env.BW_SESSION_SECRET = 'bw-security-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-security-'))
const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const { setAiOmniFetchForTests } = await import('../src/server/integrations/ai-omni-router')
const { purgeExpiredOperationalState } = await import('../src/server/scheduler')
const { setSettings } = await import('../src/server/settings')

setLocalStorageRootForTests(path.join(tmpDir, 'uploads'))
const testDb = isPg ? openPg(`bw_test_security_${Date.now().toString(36)}`) : openDatabase(path.join(tmpDir, 'security.db'))

try {
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp()

    const login = async (email: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-bw-client': 'web' }, payload: { email, password: process.env.BW_DEFAULT_STAFF_PASSWORD } })
      assert.equal(res.statusCode, 200, `${email}: ${res.body}`)
      assert.equal(JSON.parse(res.body).token, undefined, 'A web sign-in must not put the session key where a page script can read it')
      const line = [res.headers['set-cookie']].flat().find(c => String(c).startsWith(`${COOKIE}=`))
      assert.match(String(line), /HttpOnly/i)
      const headers = { cookie: String(line).split(';')[0]!, 'x-bw-client': 'web' }
      return async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
        const r = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) })
        let json: any = null
        try { json = JSON.parse(r.body) } catch { /* not JSON */ }
        return { status: r.statusCode, json, text: r.body, headers: r.headers }
      }
    }
    const warda = await login('warda@betterwaymortgages.ae')
    const shabib = await login('shabib@betterwaymortgages.ae')
    const operations = await login('operations@betterwaymortgages.ae')
    const hr = await login('hr@betterwaymortgages.ae')
    const advisor1 = await login('advisor1@betterwaymortgages.ae')
    const advisor2 = await login('advisor2@betterwaymortgages.ae')
    const idFor = (email: string) => Number(q.val(`SELECT id FROM users WHERE email = ?`, email))

    // 1. One advisor cannot see, open, change or delete another advisor's client.
    const lead = await advisor1('POST', '/api/e/leads', { company: 'Farhan Qureshi Malik', phone: '+971501112233', source: 'Website' })
    assert.equal(lead.status, 201, lead.text)
    const leadId = Number(lead.json.id ?? lead.json.record?.id)
    assert.ok(leadId > 0, lead.text)
    assert.equal((await advisor1('GET', `/api/e/leads/${leadId}`)).status, 200)
    for (const [method, payload] of [['GET', undefined], ['PUT', { company: 'Taken over' }], ['DELETE', undefined]] as const) {
      const r = await advisor2(method, `/api/e/leads/${leadId}`, payload)
      assert.ok([403, 404].includes(r.status), `${method} on another advisor's lead gave ${r.status}`)
    }
    assert.doesNotMatch((await advisor2('GET', '/api/e/leads')).text, /Farhan Qureshi/)
    assert.doesNotMatch((await advisor2('GET', '/api/e/leads/export.csv')).text, /Farhan Qureshi/)
    assert.ok([403, 404].includes((await advisor2('GET', `/api/panel/leads/${leadId}`)).status), 'Comments and files on it are closed too')

    // 2. Without signing in, nothing comes back and nothing is explained.
    for (const url of ['/api/e/leads', '/api/meta', '/api/settings', '/api/commissions', '/api/owner-suite/withdrawals']) {
      const r = await app.inject({ method: 'GET', url })
      assert.equal(r.statusCode, 401, url)
      assert.doesNotMatch(r.body, /sqlite|postgres|supabase|node_modules|github|\/src\//i)
    }

    // 3. The buttons a person sees match what the server lets them do.
    const { entities } = (await advisor1('GET', '/api/meta')).json
    assert.ok(entities.leads?.rights.create, 'An advisor can add leads')
    assert.equal(entities.digital_cards?.rights.create ?? false, false, 'An advisor cannot issue business cards')
    const card = { slug: 'test-card', user_id: idFor('advisor1@betterwaymortgages.ae'), full_name: 'Test Person', designation: 'Advisor', email: 'advisor1@betterwaymortgages.ae', phone: '+971551554680' }
    assert.equal((await advisor1('POST', '/api/e/digital_cards', card)).status, 403)
    const issued = await hr('POST', '/api/e/digital_cards', card)
    assert.equal(issued.status, 201, issued.text)

    // 4. A public business card shows only the card, and closes when it is switched off.
    const open = await app.inject({ method: 'GET', url: '/api/v1/public/card/test-card' })
    assert.equal(open.statusCode, 200)
    assert.deepEqual(Object.keys(JSON.parse(open.body).card).sort(), ['email', 'linkedin', 'name', 'nameAr', 'phone', 'photo', 'slug', 'title'])
    q.run(`UPDATE digital_cards SET active = 0 WHERE slug = 'test-card'`)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/public/card/test-card' })).statusCode, 404)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/public/vcard/test-card' })).statusCode, 404)

    // 5. A list brought in from a file is added completely or not at all.
    const before = Number(q.val(`SELECT COUNT(*) FROM leads`))
    const broken = await operations('POST', '/api/e/leads/import.csv', { csv: 'Borrower Name,Phone / WhatsApp\nGood Row,+971501234560\n,+971501234561\n' })
    assert.equal(broken.status, 400, broken.text)
    assert.match(broken.json.error, /Row 3/)
    assert.equal(Number(q.val(`SELECT COUNT(*) FROM leads`)), before, 'No row stays behind')
    const good = await operations('POST', '/api/e/leads/import.csv', { csv: 'Borrower Name,Phone / WhatsApp\nGood Row,+971501234560\nSecond Row,+971501234561\n' })
    assert.equal(good.json?.imported, 2, good.text)

    // 6. Money leaving the company needs both Owners.
    assert.equal((await operations('GET', '/api/owner-suite/withdrawals')).status, 403)
    const asked = await warda('POST', '/api/owner-suite/withdrawals', { amount_aed: 5000, reason: 'Profit share' })
    assert.equal(asked.status, 201, asked.text)
    const approve = (who: typeof warda) => who('POST', `/api/decisions/${asked.json.withdrawal.id}/decide`, { decision: 'APPROVED' })
    assert.equal((await approve(advisor1)).status, 403)
    const first = await approve(warda)
    assert.notEqual(first.json?.approval?.status, 'APPROVED', 'One Owner alone cannot finish it')
    const again = await approve(warda)
    assert.notEqual(again.json?.approval?.status, 'APPROVED', 'The same Owner cannot approve twice')
    assert.equal((await approve(shabib)).json?.approval?.status, 'APPROVED')

    // 7. A commission is paid only after it is approved, and only once.
    const mortgageCase = await advisor1('POST', '/api/e/mortgage_cases', { client_name: 'Farhan Qureshi Malik', property_value_aed: 1_500_000, loan_amount_aed: 1_000_000 })
    const caseId = Number(mortgageCase.json?.id ?? mortgageCase.json?.record?.id ?? 0)
    assert.ok(caseId > 0, mortgageCase.text)
    const commission = await warda('POST', '/api/commissions', { mortgage_case_id: caseId, loanAmountAed: 1_000_000, advisor_id: idFor('advisor1@betterwaymortgages.ae') })
    assert.equal(commission.status, 201, commission.text)
    const pay = (action: string) => warda('POST', `/api/commissions/${commission.json.commission.id}/${action}`)
    assert.equal((await pay('pay')).status, 400)
    assert.equal((await pay('approve')).status, 200)
    assert.equal((await pay('pay')).status, 200)
    assert.equal((await pay('pay')).status, 400)
    assert.equal((await pay('approve')).status, 400)

    // 8. An outside AI service never receives a client's name or numbers; staff still read them in the answer.
    let sent = ''
    setAiOmniFetchForTests(async (_url: any, init: any) => {
      sent += String(init?.body ?? '')
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Letter for [Client 1], call {{1}}' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })
    })
    setSettings({ ai_openai_api_key: 'sk-test-security-000000000000', ai_omni_route_order: ['openai'] } as any)
    const letter = await advisor1('POST', '/api/utilities/translate', { text: 'Dear FARHAN  Qureshi, your card 784-1990-1234567-1 is ready at Emirates NBD.', targetLang: 'ar' })
    if (letter.status === 200) {
      assert.match(sent, /Emirates NBD/, 'Bank names stay')
      assert.doesNotMatch(sent, /farhan|qureshi|784-1990/i)
      assert.match(letter.json.translatedText, /Farhan Qureshi.*784-1990-1234567-1/)
    } else assert.fail(`The stand-in AI service was not used: ${letter.status} ${letter.text}`)
    setAiOmniFetchForTests(null)

    // 9. Answers carry the browser protections, and no answer names the software behind it.
    const page = await app.inject({ method: 'GET', url: '/healthz' })
    for (const h of ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'permissions-policy']) assert.ok(page.headers[h], `${h} is missing`)
    assert.equal(page.headers['x-powered-by'], undefined)
    assert.equal(page.headers.server, undefined)

    // 10. The privacy policy, the terms and the third-party notices open without signing in, and name no supplier.
    for (const [url, says] of [['/privacy', /Privacy Policy/], ['/legal', /All rights reserved/], ['/terms', /Terms of Use/], ['/legal/notices.txt', /THIRD-PARTY NOTICES/]] as const) {
      const r = await app.inject({ method: 'GET', url })
      assert.equal(r.statusCode, 200, url)
      assert.match(r.body, says)
      if (!url.endsWith('.txt')) assert.doesNotMatch(r.body, /supabase|cloudflare|lightsail|\baws\b|github|firebase|livekit|zadarma|openai|scrypt/i, url)
    }

    // 11. Route points from field visits are deleted when the promised time is over; newer ones stay.
    const batch = (at: string) => q.insert(`INSERT INTO duty_location_batches(field_session_id, employee_id, user_id, points_json, recorded_at, received_at) VALUES (1, 1, 1, '[]', ?, ?)`, at, at)
    const old = batch(new Date(Date.now() - 91 * 86_400_000).toISOString())
    const recent = batch(new Date(Date.now() - 89 * 86_400_000).toISOString())
    purgeExpiredOperationalState()
    assert.equal(q.get(`SELECT id FROM duty_location_batches WHERE id = ?`, old), undefined)
    assert.ok(q.get(`SELECT id FROM duty_location_batches WHERE id = ?`, recent))

    // 12. Nobody is recorded as agreeing to marketing unless they said so.
    const { upsertWebsiteLead } = await import('../src/server/domain/case-logins')
    const consentOf = (id: unknown) => q.val(`SELECT marketing_consent FROM leads WHERE id = ?`, Number(id))
    assert.equal(consentOf(upsertWebsiteLead({ contactName: 'Asked Nothing', contactPhone: '+971507778899' }).lead.id), 'Unknown')
    assert.equal(consentOf(upsertWebsiteLead({ contactName: 'Said Yes', contactPhone: '+971507778800', marketingConsent: 'Opted in' }).lead.id), 'Opted in')

    // 13. A handover reaches only the colleague it is for, and only that person can mark it as read.
    const handed = await advisor1('POST', '/api/work/shift-handovers', { toUserId: idFor('advisor2@betterwaymortgages.ae'), note: 'Call the bank about the valuation' })
    assert.equal(handed.status, 201, handed.text)
    const inbox = (await advisor2('GET', '/api/work/shift-handovers')).json.handovers
    assert.equal(inbox.length, 1)
    assert.equal(inbox[0].note, 'Call the bank about the valuation')
    assert.equal((await hr('GET', '/api/work/shift-handovers')).json.handovers.length, 0)
    assert.equal((await hr('POST', `/api/work/shift-handovers/${inbox[0].id}/acknowledge`)).status, 400)
    assert.equal((await advisor2('POST', `/api/work/shift-handovers/${inbox[0].id}/acknowledge`)).status, 200)
    assert.equal((await advisor1('POST', '/api/work/shift-handovers', { toUserId: 999999, note: 'Nobody' })).status, 400)

    // 14. The calendar shows each person the dates of their own work, and company deadlines only with compliance access.
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10)
    assert.equal((await advisor1('POST', '/api/home/tasks', { title: 'Meet the valuer', due_date: day })).status, 201)
    const datedCase = q.insert(`INSERT INTO mortgage_cases(client_name, advisor_id, created_by, created_at, updated_at) VALUES ('Calendar Case', ?, ?, ?, ?)`, idFor('advisor1@betterwaymortgages.ae'), idFor('advisor1@betterwaymortgages.ae'), day, day)
    q.insert(`INSERT INTO case_valuations(mortgage_case_id, scheduled_date, created_at, updated_at) VALUES (?, ?, ?, ?)`, datedCase, day, day, day)
    const datesOf = async (who: typeof advisor1) => {
      const r = await who('GET', '/api/compliance/calendar')
      assert.equal(r.status, 200, r.text)
      return (r.json.calendar as Array<{ title: string; frequency: string }>)
    }
    const mine = await datesOf(advisor1)
    assert.deepEqual(mine.map(d => d.title).sort(), ['Meet the valuer', 'Valuation visit'])
    assert.deepEqual(await datesOf(advisor2), [])
    const owners = await datesOf(warda)
    assert.ok(owners.some(d => !['Case date', 'Your task'].includes(d.frequency)), 'Owners see the company deadlines')
    assert.ok(!owners.some(d => d.title === 'Meet the valuer'), 'A colleague\'s own task stays off the Owner calendar')

    // 15. Operations can open the list of delete requests, but only an Owner can decide one.
    assert.equal((await operations('GET', '/api/bw-ops/recycle-bin')).status, 200)
    assert.equal((await advisor1('GET', '/api/bw-ops/recycle-bin')).status, 403)
    assert.equal((await operations('POST', '/api/bw-ops/recycle-bin/1/decide', { decision: 'APPROVED' })).status, 403)

    await app.close()
  })
  console.log('PASS: security-and-privacy')
} finally {
  await pgPubSub.close()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
