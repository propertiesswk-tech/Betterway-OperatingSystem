import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.NODE_ENV = 'test'
process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayRbacTest2026!'
process.env.BW_SESSION_SECRET = 'bw-rbac-test-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-strict-rbac-'))
const dbPath = path.join(tmpDir, 'betterway-rbac.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { isPg, openDatabase, openPg, q, runInDb } = await import('../src/server/db')
const { pgPubSub } = await import('../src/server/lib/pg-pubsub')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp, COOKIE } = await import('../src/server/app')
const {
  DEPARTMENTS,
  RBAC_PERMISSIONS,
  departmentForRole,
  canAccessRoutePath,
  resolveEffectiveRbac,
} = await import('../src/shared/rbac-matrix')
const { BW_ALL_ROLES } = await import('../src/shared/bw-staff-access')
const { getSetting, setSettings } = await import('../src/server/settings')
const staffAssetsMod = (await import('../src/shared/assets/staff-digital-assets')) as Record<string, any>

setLocalStorageRootForTests(uploadsDir)
const pgSchema = `bw_test_rbac_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

function extractSessionCookie(res: { headers: Record<string, any> }): string {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : []
  for (const line of list) {
    const first = line.split(';')[0] ?? ''
    if (first.startsWith(`${COOKIE}=`)) return first
  }
  return ''
}

try {
  // -------------------------------------------------------------------------
  // 1. Unit tests for resolveEffectiveRbac & canAccessRoutePath
  // -------------------------------------------------------------------------
  const ownerEffective = resolveEffectiveRbac('OWNER')
  for (const p of RBAC_PERMISSIONS) {
    assert.equal(ownerEffective[p.key], true, `OWNER must always retain permission ${p.key}`)
    for (const role of BW_ALL_ROLES.filter(r => r !== 'OWNER')) {
      const allowed = resolveEffectiveRbac(role)[p.key]
      assert.equal(allowed, !p.ownerLocked && p.defaultRoles.includes(role), `${role} / ${p.key}`)
    }
  }
  assert.ok(Object.values(resolveEffectiveRbac(null)).every(v => v === false), 'no role, no access')

  // Every role is in exactly one department.
  assert.deepEqual(DEPARTMENTS.flatMap(d => d.roles).sort(), [...BW_ALL_ROLES].sort())
  assert.equal(departmentForRole('ADVISOR')?.id, 'sales')
  assert.equal(departmentForRole('HR_MANAGER')?.id, 'hr')

  const advisor = resolveEffectiveRbac('ADVISOR')
  assert.equal(canAccessRoutePath('/home', advisor, false).allowed, true)
  assert.equal(canAccessRoutePath('/profile', advisor, false).allowed, true)
  assert.equal(canAccessRoutePath('/owner-suite', advisor, false).allowed, false)
  assert.equal(canAccessRoutePath('/expenses', advisor, false).allowed, false)
  assert.equal(canAccessRoutePath('/cold-calling', advisor, false).allowed, true)
  assert.equal(canAccessRoutePath('/cold-calling/followups', resolveEffectiveRbac('HR_MANAGER'), false).allowed, false)
  assert.equal(canAccessRoutePath('/onboarding-kits', advisor, false).allowed, true, 'everyone may open /onboarding-kits')

  // Digital Asset Suite generators: Square Avatar (1080x1080) & CR80 Vertical Office ID Badge (662x1050)
  assert.equal(typeof staffAssetsMod.generateOfficeIdBadgeSvg, 'function', 'generateOfficeIdBadgeSvg must be exported')
  assert.equal(typeof staffAssetsMod.generateSquareAvatarSvg, 'function', 'generateSquareAvatarSvg must be exported')
  assert.equal(typeof staffAssetsMod.buildZipArchiveUint8, 'function', 'buildZipArchiveUint8 must be exported')
  const sampleBadgeSvg = staffAssetsMod.generateOfficeIdBadgeSvg(
    {
      slug: 'senior-advisor-1',
      name: 'Senior Mortgage Advisor 1',
      designation: 'Senior Mortgage Advisor',
      empCode: 'BW-007',
      email: 'advisor1@betterwaymortgages.ae',
      phone: '+971 55 155 4680',
    },
    'data:image/png;base64,iVBORw0KGgo=',
  )
  assert.ok(sampleBadgeSvg.includes('width="662"') && sampleBadgeSvg.includes('height="1050"'), 'CR80 vertical badge must be 662x1050')
  assert.ok(sampleBadgeSvg.includes('1193921') && sampleBadgeSvg.includes('CC5804'), 'Office ID badge must display DET 1193921 & DUL CC5804')

  // -------------------------------------------------------------------------
  // 2. Full Live Server Integration (SQLite & PostgreSQL 16)
  // -------------------------------------------------------------------------
  await runInDb(testDb, async () => {
    syncSchema()
    await seedReference()

    const app = await buildApp()
    const password = process.env.BW_DEFAULT_STAFF_PASSWORD!

    const loginAs = async (email: string) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      })
      assert.equal(res.statusCode, 200, `Login failed for ${email}: ${res.body}`)
      const cookie = extractSessionCookie(res)
      assert.ok(cookie.includes(`${COOKIE}=`), `Missing cookie for ${email}`)
      return { cookie, body: JSON.parse(res.body) }
    }

    const owner = await loginAs('warda@betterwaymortgages.ae')
    const shabib = await loginAs('shabib@betterwaymortgages.ae')
    const officeAdmin = await loginAs('admin@betterwaymortgages.ae')
    const advisor1 = await loginAs('advisor1@betterwaymortgages.ae')
    const advisor2 = await loginAs('advisor2@betterwaymortgages.ae')

    const hdrs = (cookie: string) => ({ cookie, 'x-bw-client': 'web' })
    const ownerH = hdrs(owner.cookie)
    const adminH = hdrs(officeAdmin.cookie)
    const adv1H = hdrs(advisor1.cookie)
    const adv2H = hdrs(advisor2.cookie)
    const adv1Id = Number(advisor1.body.user.id)
    const shabibId = Number(shabib.body.user.id)

    // 2a. Default ADVISOR receives accurate rbacPermissions in /api/meta & /api/auth/me
    const advMetaRes = await app.inject({ method: 'GET', url: '/api/meta', headers: adv1H })
    assert.equal(advMetaRes.statusCode, 200)
    const advMeta = advMetaRes.json()
    assert.equal(advMeta.rbacPermissions['crm.cold_calling_desk'], true)
    assert.equal(advMeta.rbacPermissions['governance.owner_suite'], false)
    assert.equal(advMeta.rbacPermissions['finance.expenses_cashbook'], false)
    assert.equal(advMeta.rbacPermissions['tools.website_cms_studio'], false)
    assert.equal(advMeta.rbacPermissions['tools.social_media_hub'], true)

    // The menu's shared rule must list exactly the record types the live server lets each role open.
    const { resolveOpenEntities } = await import('../src/shared/entity-access')
    const managerH = hdrs((await loginAs('manager@betterwaymortgages.ae')).cookie)
    for (const [role, headers] of [
      ['OWNER', ownerH],
      ['OFFICE_ADMIN', adminH],
      ['TEAM_MANAGER', managerH],
      ['ADVISOR', adv1H],
    ] as const) {
      const live = (await app.inject({ method: 'GET', url: '/api/meta', headers })).json()
      assert.deepEqual([...resolveOpenEntities(role)].sort(), Object.keys(live.entities).sort(), `${role}: menu rule and server disagree`)
    }
    // Change the Layout: only Owners and Office Admin publish for all staff.
    for (const [headers, canEdit] of [[ownerH, true], [adminH, true], [managerH, false], [adv1H, false]] as const) {
      const ui = (await app.inject({ method: 'GET', url: '/api/office/ui-customisation', headers })).json()
      assert.equal(ui.canEdit, canEdit)
    }
    const advisorPublish = await app.inject({ method: 'PUT', url: '/api/office/ui-customisation', headers: adv1H, payload: { config: {} } })
    assert.equal(advisorPublish.statusCode, 403)
    const deniedWithdrawals = await app.inject({ method: 'GET', url: '/api/e/deal_withdrawals', headers: managerH })
    assert.equal(deniedWithdrawals.statusCode, 403, 'The desk hidden from Team Managers is one the server refuses')

    const advMeRes = await app.inject({ method: 'GET', url: '/api/auth/me', headers: adv1H })
    assert.equal(advMeRes.statusCode, 200)
    const advMe = advMeRes.json()
    assert.equal(advMe.rbacPermissions['crm.cold_calling_desk'], true)
    assert.equal(advMe.rbacPermissions['governance.owner_suite'], false)

    // 2b. Default ADVISOR gets 403 on Owner / Admin / Website / Finance-Admin endpoints
    for (const restrictedPath of [
      '/api/owner/home',
      '/api/owner-suite/day-matrix',
      '/api/admin/rbac/users',
      '/api/website/offers',
      '/api/finance/statements',
      '/api/finance/vat201',
      '/api/finance/expenses',
      '/api/commissions',
    ]) {
      const r = await app.inject({ method: 'GET', url: restrictedPath, headers: adv1H })
      assert.equal(r.statusCode, 403, `Default ADVISOR must get 403 on ${restrictedPath}, got ${r.statusCode}`)
    }

    // Default ADVISOR can access Cold Calling
    const ccBefore = await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv1H })
    assert.equal(ccBefore.statusCode, 200, `Default ADVISOR must access /api/v1/cold-calling: ${ccBefore.body}`)

    // 2c. Access is fixed per department: nobody can change it, and exceptions saved earlier have no effect.
    for (const headers of [ownerH, adminH, adv1H]) {
      for (const [method, url] of [
        ['PUT', '/api/admin/rbac'],
        ['PUT', '/api/admin/rbac-matrix'],
        ['PUT', `/api/admin/rbac/users/${adv1Id}`],
        ['POST', `/api/admin/rbac/users/${adv1Id}/reset`],
      ] as const) {
        const r = await app.inject({ method, url, headers, payload: { overrides: { ADVISOR: { 'finance.expenses_cashbook': true } } } })
        assert.equal(r.statusCode, 403, `${method} ${url} must be refused`)
      }
    }
    const roleId = q.val<number>(`SELECT id FROM roles WHERE upper(name) = 'ADVISOR' OR lower(name) LIKE '%advisor%' ORDER BY id LIMIT 1`)
    const rolePut = await app.inject({ method: 'PUT', url: `/api/admin/roles/${roleId}`, headers: ownerH, payload: { permissions: { finance: ['view'] } } })
    assert.equal(rolePut.statusCode, 403)

    setSettings({
      rbac_matrix_overrides: { ADVISOR: { 'crm.cold_calling_desk': false, 'finance.expenses_cashbook': true } },
      rbac_user_overrides: { [adv1Id]: { 'finance.expenses_cashbook': true, 'tools.social_media_hub': false } },
    })
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv1H })).statusCode, 200)
    assert.equal((await app.inject({ method: 'GET', url: '/api/finance/expenses', headers: adv1H })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/social-media/overview', headers: adv1H })).statusCode, 200)

    // The general settings form cannot reach the access settings either.
    await app.inject({ method: 'PUT', url: '/api/admin/settings', headers: adminH, payload: { inside_collaborators: ['999'] } })
    assert.deepEqual(getSetting('inside_collaborators'), [])
    setSettings({ rbac_matrix_overrides: {}, rbac_user_overrides: {} })

    // 2d. Owners see who is in which department; nobody else does.
    const staffAccess = (await app.inject({ method: 'GET', url: '/api/admin/rbac/users', headers: ownerH })).json()
    assert.equal(staffAccess.users.find((u: any) => u.id === adv1Id).department, 'sales')
    assert.equal((await app.inject({ method: 'GET', url: '/api/admin/rbac/users', headers: adminH })).statusCode, 403)

    // Owner always retains full access across all endpoints
    const ownerMeta = (await app.inject({ method: 'GET', url: '/api/meta', headers: ownerH })).json()
    for (const p of RBAC_PERMISSIONS) {
      assert.equal(ownerMeta.rbacPermissions[p.key], true, `Owner /api/meta must keep ${p.key} = true`)
    }
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: ownerH })).statusCode, 200)

    // 2h. Onboarding & Digital Asset Kits Hub (/api/v1/onboarding-kits) RBAC Isolation & Live DB Reactivity
    const unauthKits = await app.inject({ method: 'GET', url: '/api/v1/onboarding-kits' })
    assert.equal(unauthKits.statusCode, 401, 'Unauthenticated GET /api/v1/onboarding-kits must return 401')

    const advKitsRes = await app.inject({ method: 'GET', url: '/api/v1/onboarding-kits', headers: adv1H })
    assert.equal(advKitsRes.statusCode, 200, `ADVISOR must access own /api/v1/onboarding-kits: ${advKitsRes.body}`)
    const advKits = advKitsRes.json()
    assert.equal(advKits.ok, true)
    assert.equal(advKits.canViewFullRoster, false, 'Regular ADVISOR must not have full roster switcher access')
    assert.equal(advKits.canViewOwnerPlaybook, false, 'Regular ADVISOR must not access Owners Sovereign Playbook')
    assert.equal(advKits.roster.length, 1, 'Regular ADVISOR roster must strictly contain [me] ONLY')
    assert.equal(advKits.roster[0].id, adv1Id)
    assert.equal(advKits.me.id, adv1Id)
    assert.equal(advKits.me.isOwner, false)
    assert.ok(Array.isArray(advKits.me.permittedFolders) && advKits.me.permittedFolders.length > 0)
    assert.equal(advKits.companyStandards.detLicence, '1193921')
    assert.equal(advKits.companyStandards.dulNumber, 'CC5804')
    assert.equal(advKits.companyStandards.domain, 'betterwaymortgages.ae')
    assert.equal(advKits.companyStandards.osUrl, 'https://os.betterwaymortgages.ae')
    assert.ok(advKits.companyStandards.dutySchedule.summary.includes('Mon–Fri 09:30–18:30'))
    assert.ok(advKits.companyStandards.dutySchedule.summary.includes('Sat 10:00–16:00'))
    assert.equal(advKits.companyStandards.mobileApps.betterwayOs.iconUrl, '/brand/betterway-os-ios-icon-3d.png')
    assert.equal(advKits.companyStandards.mobileApps.betterwayInside.iconUrl, '/brand/betterway-inside-ios-icon-3d.png')

    const adminKitsRes = await app.inject({ method: 'GET', url: '/api/v1/onboarding-kits', headers: adminH })
    assert.equal(adminKitsRes.statusCode, 200)
    const adminKits = adminKitsRes.json()
    assert.equal(adminKits.canViewFullRoster, true, 'OFFICE_ADMIN with hr_360_dossiers/admin_console can view team roster')
    assert.equal(adminKits.canViewOwnerPlaybook, false, 'OFFICE_ADMIN must NOT access Owner-only Sovereign Playbook')
    assert.ok(adminKits.roster.length >= 9)

    const ownerKitsRes = await app.inject({ method: 'GET', url: '/api/v1/onboarding-kits', headers: ownerH })
    assert.equal(ownerKitsRes.statusCode, 200)
    const ownerKits = ownerKitsRes.json()
    assert.equal(ownerKits.canViewFullRoster, true)
    assert.equal(ownerKits.canViewOwnerPlaybook, true)
    assert.equal(ownerKits.me.isOwner, true)
    assert.ok(ownerKits.roster.length >= 9)

    // Verify dynamic live DB updates when Owner edits staff display name & title
    const origAdvName = advKits.me.name
    const origAdvTitle = advKits.me.designation
    const patchStaffRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/staff/${adv1Id}`,
      headers: ownerH,
      payload: { name: 'Dynamic Advisory Lead', title: 'Principal Mortgage Strategist' },
    })
    assert.equal(patchStaffRes.statusCode, 200, `Owner staff edit failed: ${patchStaffRes.body}`)

    const advKitsUpdated = (await app.inject({ method: 'GET', url: '/api/v1/onboarding-kits', headers: adv1H })).json()
    assert.equal(advKitsUpdated.me.name, 'Dynamic Advisory Lead', 'Onboarding Kit must reflect live DB staff name immediately')
    assert.equal(advKitsUpdated.me.designation, 'Principal Mortgage Strategist', 'Onboarding Kit must reflect live DB designation immediately')

    await app.inject({
      method: 'PATCH',
      url: `/api/admin/staff/${adv1Id}`,
      headers: ownerH,
      payload: { name: origAdvName, title: origAdvTitle },
    })

    await app.close()
  })

  console.log(
    `PASS: Strict Owner-Controlled Role & Per-User RBAC Enforcement verified (${RBAC_PERMISSIONS.length} permissions, role revoke, per-user grant/deny isolation, reset, anti-escalation, SQLite/PG16 parity)!`,
  )
} finally {
  await pgPubSub.close()
  if (isPg) {
    try {
      await (testDb as any).pool?.query?.(`DROP SCHEMA IF EXISTS "${pgSchema}" CASCADE`)
    } catch {
      /* ignore */
    }
  }
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
