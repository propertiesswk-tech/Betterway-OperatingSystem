// The demo account: off unless an Owner switches it on, never near real data, and full of things to try.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-demo-account-'))
process.env.DATA_DIR = tmpDir
delete process.env.DEMO_ENABLED
delete process.env.DEMO_PASSWORD

const { mainDb, openDatabase, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { createSession } = await import('../src/server/auth')
const { buildApp, COOKIE } = await import('../src/server/app')
const { config } = await import('../src/server/config')
const { DEMO_AREAS, DEMO_SCENARIOS } = await import('../src/shared/demo-guide')
const { SIDEBAR_CATALOG_ITEMS } = await import('../src/shared/sidebar-catalog')

const ROOT = path.resolve(import.meta.dirname, '..')
const PASSWORD = 'Try-Everything-2026'
const db = openDatabase(path.join(tmpDir, 'main.db'))
const problems: string[] = []

/** Every address the router of an app knows, from its files. */
function screens(app: string): RegExp[] {
  const base = path.join(ROOT, app, 'src/app/(app)')
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
  return walk(base)
    .map(f => path.relative(base, f).replace(/\\/g, '/'))
    .filter(f => f.endsWith('.tsx') && !f.includes('_layout'))
    .map(f => '/' + f.replace(/\.tsx$/, '').split('/').filter(x => !x.startsWith('(') && x !== 'index').join('/'))
    .map(f => new RegExp(`^${f.replace(/\[[^\]]+\]/g, '[^/]+')}$`))
}

try {
  await runInDb(db, async () => {
    syncSchema()
    await seedReference()
    const app = await buildApp(db)
    const owner = q.get<{ id: number }>(`SELECT id FROM users WHERE emp_code = 'BW-001'`)!
    const advisor = q.get<{ id: number }>(`SELECT id FROM users WHERE emp_code = 'BW-007'`)!
    const as = (id: number) => ({ authorization: `Bearer ${createSession(id, '127.0.0.1', 'test').token}`, 'x-bw-client': 'native' })
    const ownerHeaders = as(owner.id)
    const signIn = (password = PASSWORD, client = 'native') => app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'x-bw-client': client }, payload: { email: config.demo.email, password } })

    // 1. Off until an Owner switches it on.
    assert.notEqual((await signIn()).statusCode, 200, 'the demo is off in a new system')
    assert.equal((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: `${COOKIE}=demo.fake-token` } })).statusCode === 200, false)
    assert.equal((await app.inject({ method: 'PUT', url: '/api/demo-account', headers: as(advisor.id), payload: { on: true, password: PASSWORD } })).statusCode, 403, 'only an Owner may switch it on')
    assert.equal((await app.inject({ method: 'PUT', url: '/api/demo-account', headers: ownerHeaders, payload: { on: true, password: 'short' } })).statusCode, 400, 'a short password is refused')
    const on = await app.inject({ method: 'PUT', url: '/api/demo-account', headers: ownerHeaders, payload: { on: true, password: PASSWORD } })
    assert.equal(on.statusCode, 200, on.body)
    assert.ok(!on.body.includes(PASSWORD), 'the password is never sent back')

    // 2. What the real system holds must be the same at the end.
    const count = () =>
      Object.fromEntries(
        q
          .all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'`)
          .filter(t => !['audit_log', 'app_rate_limits', 'settings', 'pg_pubsub_events', 'sessions'].includes(t.name))
          .map(t => [t.name, q.val<number>(`SELECT COUNT(*) FROM "${t.name}"`)]),
      )
    const before = count()

    assert.equal((await signIn('wrong-password-1')).statusCode, 401)
    const t0 = Date.now()
    const first = await signIn()
    assert.equal(first.statusCode, 200, first.body)
    const built = Date.now() - t0
    assert.ok(built < 20_000, `building the demo took ${built} ms`)
    const demoDb = app.demo.current()!
    assert.notEqual(demoDb, db)

    const unfilled = runInDb(demoDb, () => JSON.parse(q.val<string>(`SELECT value FROM settings WHERE key = 'demo_problems'`)!)) as string[]
    assert.deepEqual(unfilled, [], 'everything of the demo could be filled')

    // 3. One can be every person, and tokens do not cross over.
    let token = first.json().token as string
    const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, t = token, payload?: object) => app.inject({ method, url, headers: { authorization: `Bearer ${t}`, 'x-bw-client': 'native' }, payload })
    const guide = (await call('GET', '/api/demo/guide')).json()
    assert.equal(guide.people.length, 9)
    const tokens: Record<string, string> = {}
    for (const p of guide.people as { seat: string; name: string }[]) {
      const r = await call('POST', '/api/demo/become', token, { seat: p.seat })
      assert.equal(r.statusCode, 200, r.body)
      token = r.json().token
      tokens[p.seat] = token
      const me = (await call('GET', '/api/v1/auth/me')).json()
      assert.equal(me.user?.name ?? me.name, p.name)
      assert.equal(me.demo, true, 'the OS app shows its demo line')
      const inside = (await call('GET', '/api/inside/bootstrap')).json()
      assert.deepEqual([inside.demo, inside.user.name], [true, p.name], 'and so does Betterway Inside')
      assert.ok(inside.user.designation, 'with the title of the person, not the code of the role')
    }
    const realToken = createSession(advisor.id, '127.0.0.1', 'test').token
    assert.equal((await app.inject({ method: 'GET', url: '/api/demo/guide', headers: { cookie: `${COOKIE}=${realToken}` } })).statusCode, 403, 'the guide is only for the demo')
    assert.equal((await call('GET', '/api/demo-account')).statusCode, 403, 'the demo cannot change its own switch')
    assert.notEqual((await call('GET', '/api/v1/auth/me', token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa'))).statusCode, 200, 'a changed token is refused')

    // 4. Real data stays out of the demo, and demo data stays out of the real system.
    const secret = 'Zebra Quartz Client'
    q.insert(`INSERT INTO leads(company, contact_name, phone, status, created_at, updated_at, version) VALUES (?, ?, '+971500009999', 'New', ?, ?, 1)`, secret, secret, new Date().toISOString(), new Date().toISOString())
    for (const url of ['/api/e/leads?pageSize=200', `/api/search?q=${encodeURIComponent('Zebra')}`, '/api/v1/inside/lead-vault', '/api/users', '/api/team']) {
      const r = await call('GET', url, tokens['BW-001'])
      assert.ok(!r.body.includes('Zebra Quartz'), `${url} shows a real client in the demo`)
      assert.ok(!/@betterwaymortgages\.ae/.test(r.body.replaceAll(config.demo.email, '')), `${url} shows a real address in the demo`)
    }
    const made = await call('POST', '/api/e/leads', tokens['BW-007'], { company: 'Only In The Demo', contact_name: 'Only In The Demo', phone: '+971501239999', status: 'New' })
    assert.equal(made.statusCode, 201, made.body)
    assert.equal(q.val(`SELECT COUNT(*) FROM leads WHERE company = 'Only In The Demo'`), 0)
    q.run(`DELETE FROM leads WHERE company = ?`, secret)

    // 5. Every page of the menu has a scenario, for somebody who may open it.
    const desks = new Set(SIDEBAR_CATALOG_ITEMS.map(i => i.id as string))
    const covered = new Set(DEMO_SCENARIOS.map(s => s.desk))
    assert.deepEqual([...desks].filter(d => !covered.has(d)), [], 'pages without a scenario')
    assert.deepEqual([...covered].filter(d => !desks.has(d) && d !== 'phone'), [], 'scenarios for pages that do not exist')
    assert.equal(new Set(DEMO_SCENARIOS.map(s => s.id)).size, DEMO_SCENARIOS.length)
    assert.equal(DEMO_AREAS.flatMap(a => a.desks).length, desks.size + 1)

    // An Owner finds the switch: by searching for "demo", and before the long list of people.
    assert.ok(SIDEBAR_CATALOG_ITEMS.some(i => i.path === '/admin/users' && (i.keywords as readonly string[] | undefined)?.includes('demo')))
    const page = fs.readFileSync(path.join(ROOT, 'src/web/pages/AdminPages.tsx'), 'utf8')
    assert.ok(page.indexOf('<DemoAccountCard />') > 0 && page.indexOf('<DemoAccountCard />') < page.indexOf('<OwnerStaffManager />'), 'the demo account is under the whole staff list')

    const webRoutes = [...fs.readFileSync(path.join(ROOT, 'src/web/App.tsx'), 'utf8').matchAll(/path="(\/[^"]*)"/g)].map(m => new RegExp(`^${m[1]!.replace(/:\w+/g, '[^/]+').replace(/\*$/, '.*')}$`))
    const osScreens = screens('mobile-native')
    const insideScreens = screens('mobile-inside')
    const open: Record<string, { desks: Set<string>; records: Set<string> }> = {}
    for (const seat of Object.keys(tokens)) {
      const r = (await call('GET', '/api/v1/desks', tokens[seat])).json()
      open[seat] = { desks: new Set(r.folders.flatMap((f: { desks: { id: string }[] }) => f.desks.map(d => d.id))), records: new Set(r.records.map((x: { key: string }) => x.key)) }
    }
    const bare = (l: string) => l.split('?')[0]!
    // What each address reads to show one record.
    const READS: [RegExp, (m: RegExpMatchArray) => string][] = [
      [/^\/(?:e|records)\/(\w+)\/(\d+)$/, m => `/api/e/${m[1]}/${m[2]}`],
      [/^\/(?:e|records)\/(\w+)$/, m => `/api/e/${m[1]}`],
      [/^\/coordinator\?case=(\d+)$|^\/case-file\/(\d+)$/, m => `/api/v1/case-logins/${m[1] ?? m[2]}`],
      [/^\/enquiries\?open=(\d+)$|^\/enquiries\/(\d+)$/, m => `/api/v1/enquiry-desk/${m[1] ?? m[2]}`],
      [/^\/enquiry\/(\d+)$/, m => `/api/v1/enquiries/${m[1]}`],
      [/^\/case-groups\?group=(\d+)$|^\/case-group\/(\d+)$/, m => `/api/v1/case-groups/${m[1] ?? m[2]}`],
      [/^\/task\/(\d+)$/, m => `/api/v1/tasks/${m[1]}`],
      [/^\/my-team\?question=(\d+)$|^\/staff-question\/(\d+)$/, m => `/api/v1/staff-questions/${m[1] ?? m[2]}`],
      [/^\/call-sheet\/(\d+)$/, m => `/api/v1/cold-calling/${m[1]}/reports`],
      [/^\/person\/(\d+)$/, m => `/api/v1/team/person/${m[1]}`],
      [/^\/my-team\?tab=teams$|^\/team-builder$/, () => '/api/v1/teams'],
      [/^\/chat\/(\d+)$/, m => `/api/chat/threads/${m[1]}/messages`],
    ]
    const LISTS: [RegExp, string, string][] = [
      [/^\/case\/(\d+)$/, '/api/v1/pipeline/cases', 'cases'],
      [/^\/lead\/(\d+)$/, '/api/v1/inside/lead-vault', 'leads'],
      [/^\/approval\/(\d+)$/, '/api/decisions', 'decisions'],
      [/^\/staff-reports\/(\d+)$/, '/api/v1/staff-reports', 'reports'],
      [/^\/office\/warning\?id=(\d+)$/, '/api/v1/office/warnings', 'rows'],
      [/^\/office\/invoice\?id=(\d+)$/, '/api/v1/office/invoices', 'rows'],
    ]
    const text = new Map(DEMO_SCENARIOS.map(s => [s.id, s]))
    for (const s of guide.scenarios as { id: string; web?: string; os?: string; inside?: string }[]) {
      const { seat, desk, steps, title, story } = text.get(s.id)!
      const say = (m: string) => problems.push(`${s.id} (${seat}): ${m}`)
      if (!title || !story || !steps.length) say('has no words')
      if (desk !== 'phone' && !s.web) say('has no page in the OS')
      if (desk !== 'phone' && !open[seat]!.desks.has(desk)) say('this person cannot open the page')
      for (const [where, link, known] of [['web', s.web, webRoutes], ['os', s.os, osScreens], ['inside', s.inside, insideScreens]] as const) {
        if (!link) continue
        if (/[{}]|undefined|NaN/.test(link)) say(`${where} link is not filled: ${link}`)
        if (!known.some(r => r.test(bare(link)))) say(`${where} link goes nowhere: ${link}`)
        for (const [re, url] of READS) {
          const m = link.match(re)
          if (!m) continue
          const r = await call('GET', url(m), tokens[seat])
          if (r.statusCode !== 200) say(`${where} ${link}: ${r.statusCode} ${r.body.slice(0, 120)}`)
          else if (url(m).match(/^\/api\/e\/\w+$/) && !r.json().rows?.length) say(`${where} ${link}: the list is empty`)
        }
        for (const [re, url, key] of LISTS) {
          const m = link.match(re)
          if (!m) continue
          const r = await call('GET', url, tokens[seat])
          if (!(r.json()[key] as { id: unknown }[] | undefined)?.some(x => String(x.id) === m[1])) say(`${where} ${link}: not in ${url} (${r.statusCode})`)
        }
        const rec = where === 'os' && link.match(/^\/records\/(\w+)/)
        if (rec && !open[seat]!.records.has(rec[1]!)) say(`the app does not show ${rec[1]}`)
      }
    }
    assert.deepEqual(problems, [], 'scenarios that do not work')

    // Photos: drawn ones only, open without a sign-in as the phone apps need it, and never the photo of a real colleague.
    const photos = (await call('GET', '/api/inside/bootstrap')).json().photos as Record<string, string>
    assert.equal(Object.keys(photos).length, 8, 'everybody but the person of the scenario has a photo')
    for (const p of Object.values(photos)) {
      assert.match(p, /^\/api\/v1\/public\/staff-photo\/[a-f0-9]{32}\.jpg$/, 'no photo that came with the system')
      assert.equal((await app.inject({ method: 'GET', url: p })).statusCode, 200, 'the apps load a picture without the sign-in')
    }
    const meta = (await call('GET', '/api/meta')).json()
    assert.deepEqual(meta.staffPortraitSlugs, [])
    const mine = (await call('GET', '/api/v1/staff-photo/me', tokens['BW-008'])).json().photo
    assert.equal((await call('DELETE', '/api/v1/staff-photo/me', tokens['BW-008'])).statusCode, 200)

    // 6. Start again brings everything back.
    assert.equal((await call('POST', '/api/demo/start-again', tokens['BW-007'])).statusCode, 200)
    const again = app.demo.current()!
    assert.equal((await call('GET', '/api/v1/staff-photo/me', tokens['BW-008'])).json().photo, mine)
    assert.equal((await app.inject({ method: 'GET', url: mine })).statusCode, 200, 'a removed photo is there again')
    assert.equal(runInDb(again, () => q.val(`SELECT COUNT(*) FROM leads WHERE company = 'Only In The Demo'`)), 0)

    // 7. Nothing of this touched the real system, and switching off ends every demo session.
    assert.deepEqual(count(), before, 'the real system is unchanged')
    assert.equal((await app.inject({ method: 'PUT', url: '/api/demo-account', headers: ownerHeaders, payload: { on: false } })).statusCode, 200)
    assert.notEqual((await call('GET', '/api/v1/auth/me', tokens['BW-007'])).statusCode, 200)
    assert.notEqual((await signIn()).statusCode, 200)

    // 8. All traffic to the outside goes through one place, which knows about the demo.
    const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(d, e.name)) : e.name.endsWith('.ts') ? [path.join(d, e.name)] : []))
    const loose = files(path.join(ROOT, 'src/server')).filter(f => !f.endsWith('net-guard.ts')).flatMap(f => fs.readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/(^|[^.\w])fetch\(/.test(l) && !/^\s*(\/\/|\*)/.test(l) ? [`${path.relative(ROOT, f)}:${i + 1}`] : [])))
    assert.deepEqual(loose, [], 'use outsideFetch(), so that the demo never talks to the outside')

    app.demo.stop()
    await app.close()
    console.log(`demo-account: ${DEMO_SCENARIOS.length} scenarios on ${desks.size} pages for 9 people, built in ${built} ms`)
  })
} finally {
  db.close()
  mainDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
process.exit(0)
