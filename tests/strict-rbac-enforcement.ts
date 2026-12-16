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
  RBAC_PERMISSIONS,
  canAccessRoutePath,
  resolveEffectiveRbac,
} = await import('../src/shared/rbac-matrix')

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
  const ownerEffective = resolveEffectiveRbac(
    'OWNER',
    { OWNER: { 'governance.owner_suite': false, 'crm.cold_calling_desk': false } },
    { 'governance.owner_suite': false, 'governance.rbac_audit_manage': false },
  )
  for (const p of RBAC_PERMISSIONS) {
    assert.equal(ownerEffective[p.key], true, `OWNER must always retain permission ${p.key}`)
  }

  const advEscalationAttempt = resolveEffectiveRbac(
    'ADVISOR',
    { ADVISOR: { 'governance.owner_suite': true, 'governance.rbac_audit_manage': true } },
    { 'governance.owner_suite': true, 'finance.vat201_consolidated': true, 'crm.phone_unmask_direct': true },
  )
  assert.equal(advEscalationAttempt['governance.owner_suite'], false, 'ownerLocked governance.owner_suite must stay false for ADVISOR')
  assert.equal(advEscalationAttempt['governance.rbac_audit_manage'], false, 'ownerLocked rbac_audit_manage must stay false for ADVISOR')
  assert.equal(advEscalationAttempt['finance.vat201_consolidated'], false, 'ownerLocked vat201 must stay false for ADVISOR')
  assert.equal(advEscalationAttempt['crm.phone_unmask_direct'], false, 'ownerLocked phone_unmask must stay false for ADVISOR')

  assert.equal(canAccessRoutePath('/home', advEscalationAttempt, false).allowed, true)
  assert.equal(canAccessRoutePath('/profile', advEscalationAttempt, false).allowed, true)
  assert.equal(canAccessRoutePath('/owner-suite', advEscalationAttempt, false).allowed, false)
  assert.equal(canAccessRoutePath('/expenses', advEscalationAttempt, false).allowed, false)
  assert.equal(canAccessRoutePath('/cold-calling', advEscalationAttempt, false).allowed, true)

  const advNoColdCalling = resolveEffectiveRbac('ADVISOR', { ADVISOR: { 'crm.cold_calling_desk': false } })
  assert.equal(canAccessRoutePath('/cold-calling', advNoColdCalling, false).allowed, false)
  assert.equal(canAccessRoutePath('/cold-calling/followups', advNoColdCalling, false).allowed, false)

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

    // 2c. Owner revokes crm.cold_calling_desk at ROLE level for ADVISOR -> immediate 403 + meta update!
    const revokeRoleRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/rbac',
      headers: ownerH,
      payload: {
        overrides: {
          ADVISOR: { 'crm.cold_calling_desk': false },
        },
      },
    })
    assert.equal(revokeRoleRes.statusCode, 200, `Role revoke failed: ${revokeRoleRes.body}`)

    const ccAdv1AfterRevoke = await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv1H })
    assert.equal(ccAdv1AfterRevoke.statusCode, 403, 'advisor1 must immediately get 403 after role revoke')
    const ccAdv2AfterRevoke = await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv2H })
    assert.equal(ccAdv2AfterRevoke.statusCode, 403, 'advisor2 must immediately get 403 after role revoke')
    const ccEntityAfterRevoke = await app.inject({ method: 'GET', url: '/api/e/cold_calls', headers: adv1H })
    assert.equal(ccEntityAfterRevoke.statusCode, 403, '/api/e/cold_calls must also return 403 after role revoke')

    const adv1MetaAfterRevoke = (await app.inject({ method: 'GET', url: '/api/meta', headers: adv1H })).json()
    assert.equal(adv1MetaAfterRevoke.rbacPermissions['crm.cold_calling_desk'], false)
    assert.equal(adv1MetaAfterRevoke.entities?.cold_calls, undefined, 'cold_calls entity must be filtered out of /api/meta')

    // 2d. Owner grants PER-USER override to advisor1 (allow cold_calling + expenses, deny social_media_hub)
    const userOvRes = await app.inject({
      method: 'PUT',
      url: `/api/admin/rbac/users/${adv1Id}`,
      headers: ownerH,
      payload: {
        overrides: {
          'crm.cold_calling_desk': true,
          'finance.expenses_cashbook': true,
          'tools.social_media_hub': false,
        },
      },
    })
    assert.equal(userOvRes.statusCode, 200, `Per-user override PUT failed: ${userOvRes.body}`)
    const userOvJson = userOvRes.json()
    assert.equal(userOvJson.effective['crm.cold_calling_desk'], true)
    assert.equal(userOvJson.effective['finance.expenses_cashbook'], true)
    assert.equal(userOvJson.effective['tools.social_media_hub'], false)

    // advisor1 IMMEDIATELY gains access to Cold Calling & Expenses, and loses Social Media Hub!
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv1H })).statusCode, 200)
    assert.equal((await app.inject({ method: 'GET', url: '/api/finance/expenses', headers: adv1H })).statusCode, 200)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/social-media/overview', headers: adv1H })).statusCode, 403)

    // advisor2 remains STRICTLY governed by the role policy!
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv2H })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/finance/expenses', headers: adv2H })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/social-media/overview', headers: adv2H })).statusCode, 200)

    // Verify Owner list & detail endpoints report accurate override counts
    const usersSummary = (await app.inject({ method: 'GET', url: '/api/admin/rbac/users', headers: ownerH })).json()
    assert.equal(usersSummary.ok, true)
    const adv1Row = usersSummary.users.find((u: any) => u.id === adv1Id)
    assert.ok(adv1Row, 'advisor1 must appear in GET /api/admin/rbac/users')
    assert.equal(adv1Row.overrideCount, 3)
    assert.equal(adv1Row.allowOverrides, 2)
    assert.equal(adv1Row.denyOverrides, 1)

    const adv1Detail = (await app.inject({ method: 'GET', url: `/api/admin/rbac/users/${adv1Id}`, headers: ownerH })).json()
    assert.equal(adv1Detail.userOverrides['crm.cold_calling_desk'], true)
    assert.equal(adv1Detail.userOverrides['tools.social_media_hub'], false)

    // 2e. Reset advisor1 back to role policy -> immediately loses cold_calling/expenses & regains social_media_hub
    const resetRes = await app.inject({
      method: 'POST',
      url: `/api/admin/rbac/users/${adv1Id}/reset`,
      headers: ownerH,
      payload: {},
    })
    assert.equal(resetRes.statusCode, 200, `Reset failed: ${resetRes.body}`)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: adv1H })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/finance/expenses', headers: adv1H })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/social-media/overview', headers: adv1H })).statusCode, 200)

    // 2f. Non-Owners attempting RBAC mutations MUST receive 403
    for (const badHeaders of [adv1H, adminH]) {
      assert.equal(
        (await app.inject({ method: 'PUT', url: '/api/admin/rbac', headers: badHeaders, payload: { overrides: {} } })).statusCode,
        403,
      )
      assert.equal(
        (await app.inject({ method: 'PUT', url: '/api/admin/rbac-matrix', headers: badHeaders, payload: { overrides: {} } })).statusCode,
        403,
      )
      assert.equal(
        (await app.inject({ method: 'GET', url: '/api/admin/rbac/users', headers: badHeaders })).statusCode,
        403,
      )
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: `/api/admin/rbac/users/${adv1Id}`,
            headers: badHeaders,
            payload: { overrides: { 'crm.cold_calling_desk': true } },
          })
        ).statusCode,
        403,
      )
    }

    // 2g. Owner cannot grant ownerLocked permission to non-Owner or restrict another Owner
    const lockErr = await app.inject({
      method: 'PUT',
      url: `/api/admin/rbac/users/${adv1Id}`,
      headers: ownerH,
      payload: { overrides: { 'governance.owner_suite': true } },
    })
    assert.equal(lockErr.statusCode, 403, 'Granting ownerLocked permission to non-Owner must return 403')

    const ownerMutErr = await app.inject({
      method: 'PUT',
      url: `/api/admin/rbac/users/${shabibId}`,
      headers: ownerH,
      payload: { overrides: { 'crm.cold_calling_desk': false } },
    })
    assert.equal(ownerMutErr.statusCode, 403, 'Restricting an Owner account must return 403')

    // Owner always retains full access across all endpoints
    const ownerMeta = (await app.inject({ method: 'GET', url: '/api/meta', headers: ownerH })).json()
    for (const p of RBAC_PERMISSIONS) {
      assert.equal(ownerMeta.rbacPermissions[p.key], true, `Owner /api/meta must keep ${p.key} = true`)
    }
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/cold-calling', headers: ownerH })).statusCode, 200)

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
