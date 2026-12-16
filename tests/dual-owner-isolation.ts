import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { ENTITIES, ENTITY_LIST, MODULE_DEFS, validateMeta } from '../src/shared/entities'
import { BW_STAFF_ACCOUNTS, getCaseLoginScope, isOwnerBwUser, resolveBwRole } from '../src/shared/bw-staff-access'
import { resolveAccountsConfig } from '../src/server/config'
import { isPg, openDatabase, openPg, type PgDatabase, q, runInDb } from '../src/server/db'
import { pgPubSub } from '../src/server/lib/pg-pubsub'
import { syncSchema } from '../src/server/schema'
import { seedReference } from '../src/server/seed'
import {
  createSession,
  hashPassword,
  loadUser,
  passwordFingerprint,
  revokeOtherSessions,
  sessionHash,
  userFromToken,
  verifyPassword,
} from '../src/server/auth'
import {
  assertCaseLoginAccess,
  assertFastTrackAccess,
  createOwnerApproval,
  createRecord,
  decideDualOwnerApproval,
  filterCaseLoginsForActor,
  filterFastTrackForActor,
  getDef,
  getRecord,
  requestDeleteOrExecute,
  SYSTEM_CTX,
} from '../src/server/engine'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-dual-owner-'))
const dbPath = path.join(tmpDir, 'betterway-test.db')
const pgSchema = `bw_test_dual_${Date.now().toString(36)}`
const testDb = isPg ? openPg(pgSchema) : openDatabase(dbPath)

try {
  await runInDb(testDb, async () => {
    // 1. Entity DSL integrity & zero brokerage leakage
    const metaErrors = validateMeta()
    assert.deepEqual(metaErrors, [], `validateMeta() must return 0 errors, got: ${metaErrors.join('; ')}`)
    assert.ok(MODULE_DEFS.length >= 12, 'MODULE_DEFS must define mortgage platform modules')
    assert.ok(ENTITY_LIST.length >= 50, `Expected >=50 mortgage-native entities, got ${ENTITY_LIST.length}`)

    const FORBIDDEN_REAL_ESTATE_KEYS = [
      'mandates',
      'leases',
      'rent_schedules',
      'pdc_cheques',
      'portal_listings',
      'handovers',
      'snagging_items',
      'escrow_accounts',
      'offplan_assignments',
      'ejari',
      'trakheesi',
    ]
    for (const badKey of FORBIDDEN_REAL_ESTATE_KEYS) {
      assert.equal(ENTITIES[badKey], undefined, `Forbidden real-estate brokerage entity key found: ${badKey}`)
    }

    const REQUIRED_MORTGAGE_KEYS = [
      'banks',
      'bank_products',
      'apl_projects',
      'mortgage_cases',
      'bank_submissions',
      'mortgage_proposals',
      'client_mandates',
      'bank_consultations',
      'case_valuations',
      'fol_records',
      'developer_nocs',
      'dld_mortgage_filings',
      'manager_cheques',
      'rate_reset_schedules',
      'deal_withdrawals',
      'partner_agencies',
      'partner_referrals',
      'partner_payouts',
      'invoices',
      'agent_commissions',
      'commission_payments',
      'custom_invoices',
      'expenses',
      'payout_requests',
      'employees',
      'attendance',
      'leave_requests',
      'immigration_cases',
      'payslips',
      'employee_warnings',
      'field_sessions',
      'daily_reports',
      'kyc_checks',
      'aml_reports',
      'compliance_cases',
      'agent_authorisations',
      'tasks',
      'projects',
      'workflow_runs',
      'universal_approvals',
      'recycle_bin_requests',
      'master_change_requests',
      'esign_requests',
      'digital_cards',
      'doc_templates',
      'generated_docs',
      'website_offers',
      'website_banners',
      'social_campaigns',
      'case_study_scenarios',
    ]
    for (const key of REQUIRED_MORTGAGE_KEYS) {
      assert.ok(ENTITIES[key], `Missing required mortgage entity key: ${key}`)
    }

    // 2. Schema sync & production-clean reference seed (idempotent)
    syncSchema()
    syncSchema()
    await seedReference()
    await seedReference()

    assert.equal(q.val<number>(`SELECT COUNT(*) FROM banks WHERE deleted_at IS NULL`), 24, 'Must seed exactly 24 UAE partner banks')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM communities WHERE deleted_at IS NULL`), 60, 'Must seed exactly 60 UAE communities')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM doc_templates WHERE deleted_at IS NULL`), 40, 'Must seed exactly 40 mortgage doc templates')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM users WHERE deleted_at IS NULL`), 9, 'Must seed exactly 9 staff accounts')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM roles WHERE deleted_at IS NULL`), 7, 'Must seed exactly 7 Betterway roles')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE deleted_at IS NULL`), 0, 'Production seed must have 0 mock mortgage cases')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM leads WHERE deleted_at IS NULL`), 0, 'Production seed must have 0 mock leads')

    const legalEntity = q.get<{ name_ar: string }>(`SELECT name_ar FROM legal_entities WHERE code = 'BW' AND deleted_at IS NULL`)
    assert.equal(legalEntity?.name_ar, 'بيترواي لوساطة الرهن العقاري ذ.م.م', 'Arabic legal name must be strictly Mortgage Broker')
    const seededEmpNos = q
      .all<{ email: string; emp_no: string }>(`SELECT lower(email) AS email, emp_no FROM employees WHERE deleted_at IS NULL`)
      .map(r => [r.email, r.emp_no])
    const empNoByEmail = new Map(seededEmpNos as Array<[string, string]>)
    for (const staff of BW_STAFF_ACCOUNTS) {
      assert.equal(empNoByEmail.get(staff.email.toLowerCase()), staff.empCode, `Employee emp_no mismatch for ${staff.email}`)
    }

    // 2b. BW_DEFAULT_STAFF_PASSWORD precedence, advisorPasswordGenerated & prod one-time seed logging
    const prodShared = resolveAccountsConfig({
      NODE_ENV: 'production',
      BW_DEFAULT_STAFF_PASSWORD: 'BetterwaySharedProd2026!',
      OWNER_PASSWORD: 'OwnerExplicitPass2026!',
    })
    assert.equal(prodShared.ownerPassword, 'OwnerExplicitPass2026!')
    assert.equal(prodShared.ownerPasswordGenerated, false)
    assert.equal(prodShared.owner2Password, 'BetterwaySharedProd2026!')
    assert.equal(prodShared.owner2PasswordGenerated, false)
    assert.equal(prodShared.advisorPassword, 'BetterwaySharedProd2026!')
    assert.equal(prodShared.advisorPasswordGenerated, false)

    const prodExplicitAdvisor = resolveAccountsConfig({
      NODE_ENV: 'production',
      ADVISOR_PASSWORD: 'AdvisorOnlyPass2026!',
    })
    assert.equal(prodExplicitAdvisor.advisorPassword, 'AdvisorOnlyPass2026!')
    assert.equal(prodExplicitAdvisor.advisorPasswordGenerated, false)
    assert.equal(prodExplicitAdvisor.ownerPasswordGenerated, true)

    const prodNoPw = resolveAccountsConfig({ NODE_ENV: 'production', BW_DEFAULT_STAFF_PASSWORD: 'short' })
    assert.equal(prodNoPw.ownerPasswordGenerated, true)
    assert.equal(prodNoPw.advisorPasswordGenerated, true)
    assert.notEqual(prodNoPw.advisorPassword, 'short', 'Short BW_DEFAULT_STAFF_PASSWORD (<12 chars) must be rejected')

    const prodSeedScriptPath = path.join(tmpDir, 'prod-seed-check.mts')
    fs.writeFileSync(
      prodSeedScriptPath,
      [
        `import { openDatabase, runInDb, q } from ${JSON.stringify(pathToFileURL(path.resolve('src/server/db.ts')).href)}`,
        `import { syncSchema } from ${JSON.stringify(pathToFileURL(path.resolve('src/server/schema.ts')).href)}`,
        `import { seedReference } from ${JSON.stringify(pathToFileURL(path.resolve('src/server/seed.ts')).href)}`,
        `async function main() {`,
        `  const db = openDatabase(process.env.TEST_PROD_DB!)`,
        `  await runInDb(db, async () => {`,
        `    syncSchema()`,
        `    await seedReference()`,
        `    const flags = q.all('SELECT lower(email) AS email, must_change_password FROM users ORDER BY email')`,
        `    console.log('FLAGS:' + JSON.stringify(flags))`,
        `  })`,
        `  db.close()`,
        `}`,
        `main().catch(err => { console.error(err); process.exit(1) })`,
      ].join('\n'),
    )

    const prodDb1 = path.join(tmpDir, 'prod-seed-random.db')
    const boot1 = execFileSync(process.execPath, [...process.execArgv, prodSeedScriptPath], {
      env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'production', TEST_PROD_DB: prodDb1, OWNER_PASSWORD: '', BW_DEFAULT_STAFF_PASSWORD: '', ADVISOR_PASSWORD: '' },
      encoding: 'utf8',
    })
    assert.ok(boot1.includes('[Betterway Seed] One-time initial password for warda@betterwaymortgages.ae:'), 'First prod boot must print generated password once')
    assert.ok(boot1.includes('[Betterway Seed] One-time initial password for advisor1@betterwaymortgages.ae:'), 'First prod boot must print generated advisor password once')
    const flags1 = JSON.parse(boot1.split('FLAGS:')[1]!.trim()) as Array<{ email: string; must_change_password: number }>
    assert.ok(flags1.every(f => Number(f.must_change_password) === 1), 'Random prod accounts must force password change on first login')

    const boot2 = execFileSync(process.execPath, [...process.execArgv, prodSeedScriptPath], {
      env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'production', TEST_PROD_DB: prodDb1, OWNER_PASSWORD: '', BW_DEFAULT_STAFF_PASSWORD: '', ADVISOR_PASSWORD: '' },
      encoding: 'utf8',
    })
    assert.equal(boot2.includes('[Betterway Seed] One-time initial password'), false, 'Subsequent boots must never re-print one-time passwords')

    const prodDb2 = path.join(tmpDir, 'prod-seed-shared.db')
    const bootShared = execFileSync(process.execPath, [...process.execArgv, prodSeedScriptPath], {
      env: { ...process.env, DATABASE_URL: '', NODE_ENV: 'production', TEST_PROD_DB: prodDb2, OWNER_PASSWORD: '', BW_DEFAULT_STAFF_PASSWORD: 'BetterwaySharedProd2026!', ADVISOR_PASSWORD: '' },
      encoding: 'utf8',
    })
    assert.equal(bootShared.includes('[Betterway Seed] One-time initial password'), false, 'Explicit BW_DEFAULT_STAFF_PASSWORD must not trigger random password logs')
    const flagsShared = JSON.parse(bootShared.split('FLAGS:')[1]!.trim()) as Array<{ email: string; must_change_password: number }>
    assert.ok(flagsShared.every(f => Number(f.must_change_password) === 0), 'BW_DEFAULT_STAFF_PASSWORD accounts must have must_change_password=0')

    const userByEmail = (email: string) => {
      const row = q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email.toLowerCase())
      assert.ok(row, `Seeded user missing: ${email}`)
      const loaded = loadUser(row.id)
      assert.ok(loaded, `loadUser failed for: ${email}`)
      return loaded
    }

    const warda = userByEmail('warda@betterwaymortgages.ae')
    const shabib = userByEmail('shabib@betterwaymortgages.ae')
    const admin = userByEmail('admin@betterwaymortgages.ae')
    const daniel = userByEmail('manager@betterwaymortgages.ae')
    const elton = userByEmail('operations@betterwaymortgages.ae')
    const asif = userByEmail('advisor1@betterwaymortgages.ae')
    const reshma = userByEmail('advisor2@betterwaymortgages.ae')

    assert.equal(isOwnerBwUser(warda), true)
    assert.equal(isOwnerBwUser(shabib), true)
    assert.equal(isOwnerBwUser(admin), false)
    assert.equal(resolveBwRole(daniel), 'TEAM_MANAGER')
    assert.equal(resolveBwRole(elton), 'OPERATIONS_MANAGER')
    assert.equal(getCaseLoginScope(asif), 'CREATOR_ONLY')

    // 3. Review Focus #4: 2-of-2 Dual-Owner approval for delete_bin_requests & payout_requests; 1-of-2 for standard approvals
    const nonOwnerApprovalErr = (() => {
      const app = createOwnerApproval({
        approvalKind: 'WEBSITE_PUBLISH',
        referenceTable: 'website_offers',
        referenceId: 'OFF-1',
        title: 'Publish mortgage offer',
        summary: 'Test 1-of-2 offer publish',
        requestedBy: admin.id,
      })
      assert.throws(
        () => decideDualOwnerApproval(app.id, admin, 'APPROVED', 'Admin trying to approve'),
        (e: any) => e?.status === 403,
        'Non-owner must receive 403 when attempting Owner approval',
      )
      return app
    })()

    const stdApproved = decideDualOwnerApproval(nonOwnerApprovalErr.id, warda, 'APPROVED', 'Warda publishes offer')
    assert.equal(stdApproved.status, 'APPROVED', 'Standard WEBSITE_PUBLISH approval must finalize on 1-of-2 Owner approval')

    const delApproval = createOwnerApproval({
      approvalKind: 'DELETE_PURGE',
      referenceTable: 'delete_bin_requests',
      referenceId: 'BIN-001',
      title: 'Purge obsolete lead',
      summary: 'Duplicate client lead purge',
      requestedBy: admin.id,
    })
    assert.equal(delApproval.status, 'PENDING')
    assert.equal(Number(delApproval.requires_dual_owner), 1)

    const delStep1 = decideDualOwnerApproval(delApproval.id, warda, 'APPROVED', 'Owner 1 sign-off')
    assert.equal(delStep1.status, 'OWNER_1_APPROVED', 'First Owner sign-off on delete_bin_requests must stay OWNER_1_APPROVED')

    assert.throws(
      () => decideDualOwnerApproval(delApproval.id, warda, 'APPROVED', 'Same owner retry'),
      (e: any) => e?.status === 409,
      'Same Owner approving 2-of-2 request twice must throw 409',
    )

    const delStep2 = decideDualOwnerApproval(delApproval.id, shabib, 'APPROVED', 'Owner 2 sign-off')
    assert.equal(delStep2.status, 'APPROVED', 'Second distinct Co-Owner must finalize delete_bin_requests to APPROVED')

    const payoutApproval = createOwnerApproval({
      approvalKind: 'PAYOUT_RELEASE',
      referenceTable: 'payout_requests',
      referenceId: 'PAY-001',
      title: 'Release Partner Payout',
      summary: 'AED 15,000 partner payout',
      amountAed: 15000,
      requestedBy: admin.id,
    })
    const payStep1 = decideDualOwnerApproval(payoutApproval.id, shabib, 'APPROVED', 'Shabib 1st sign-off')
    assert.equal(payStep1.status, 'OWNER_1_APPROVED', 'First Owner sign-off on payout_requests must stay OWNER_1_APPROVED')
    assert.throws(
      () => decideDualOwnerApproval(payoutApproval.id, shabib, 'APPROVED', 'Duplicate Shabib'),
      (e: any) => e?.status === 409,
      'Same Owner approving payout_requests twice must throw 409',
    )
    const payStep2 = decideDualOwnerApproval(payoutApproval.id, warda, 'APPROVED', 'Warda 2nd sign-off')
    assert.equal(payStep2.status, 'APPROVED', 'Second distinct Co-Owner must finalize payout_requests to APPROVED')

    // Also verify non-owner deletion queues into recycle_bin_requests + 2-of-2 owner_approvals
    const createdLead = createRecord(
      getDef('leads'),
      { company: 'Delete Queue Client', phone: '+971501112233', status: 'New' },
      SYSTEM_CTX,
    )
    const queued = requestDeleteOrExecute(getDef('leads'), createdLead.id, { user: admin }, 'Duplicate test lead created in error')
    assert.equal(queued.pending_owner_approval, true)
    assert.ok(queued.bin_request_id, 'Non-owner deletion must queue a recycle_bin_requests item')
    assert.ok(queued.approval_id, 'Non-owner deletion must create a 2-of-2 owner_approvals gate')
    const leadStillAlive = q.get(`SELECT deleted_at FROM leads WHERE id = ?`, createdLead.id)
    assert.equal(leadStillAlive?.deleted_at, null, 'Lead must NOT be deleted before 2-of-2 Owner sign-off')

    // 4. Privacy Fast-Track OWNER_PRIVATE_LOCK isolation
    const now = new Date().toISOString()
    const privateJobId = q.insert(
      `INSERT INTO privacy_fast_track_jobs (ref_code, created_by_owner_id, private_to_owner_id, client_name, property_label, deal_type, deal_value_aed, expected_cash_aed, urgency, stage_12, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'FT-2026-PRIVATE',
      warda.id,
      warda.id,
      'Private VIP Client',
      'Palm Jumeirah Signature Villa',
      'Residential Mortgage',
      20000000,
      150000,
      'VIP_PRIVATE',
      '05_SUBMIT',
      'Active',
      warda.id,
      now,
      now,
    )
    const sharedJobId = q.insert(
      `INSERT INTO privacy_fast_track_jobs (ref_code, created_by_owner_id, private_to_owner_id, client_name, property_label, deal_type, deal_value_aed, expected_cash_aed, urgency, stage_12, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'FT-2026-SHARED',
      warda.id,
      null,
      'Shared Executive Client',
      'Emirates Hills Villa',
      'Equity Release',
      15000000,
      120000,
      'CONFIDENTIAL',
      '06_PRE_APPROVAL',
      'Active',
      warda.id,
      now,
      now,
    )
    const privateJob = q.get(`SELECT * FROM privacy_fast_track_jobs WHERE id = ?`, privateJobId)!
    const sharedJob = q.get(`SELECT * FROM privacy_fast_track_jobs WHERE id = ?`, sharedJobId)!

    assertFastTrackAccess(privateJob, warda)
    assert.throws(
      () => assertFastTrackAccess(privateJob, shabib),
      (e: any) => e?.status === 403 && /OWNER_PRIVATE_LOCK/.test(String(e?.message)),
      'Shabib must get 403 OWNER_PRIVATE_LOCK when accessing Warda private fast-track job',
    )
    assert.throws(
      () => assertFastTrackAccess(privateJob, admin),
      (e: any) => e?.status === 403,
      'Non-owners must be blocked from fast-track jobs',
    )
    assertFastTrackAccess(sharedJob, warda)
    assertFastTrackAccess(sharedJob, shabib)
    assert.equal(filterFastTrackForActor([privateJob, sharedJob], shabib).length, 1)
    assert.equal(filterFastTrackForActor([privateJob, sharedJob], warda).length, 2)

    // 5. case_logins row-level scoping (non-overridable by /admin/roles)
    const caseLoginId = q.insert(
      `INSERT INTO case_logins (ref_id, created_by_user_id, created_by_name, created_by_role, team_manager_user_id, operations_manager_id, created_date_dubai, lead_channel, pipeline_stage, property_details_json, main_applicant_json, co_borrower_json, stage_history_json, portal_temp_password_hash, portal_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'BW-LGN-2026-0001',
      asif.id,
      asif.name,
      'ADVISOR',
      daniel.id,
      elton.id,
      '2026-12-15',
      'Direct',
      '04_COLLECT_PAPERS',
      '{}',
      JSON.stringify({ fullName: 'Client A', workEmail: 'client.a@corp.ae' }),
      JSON.stringify({ fullName: 'Co-Borrower A', workEmail: 'co.a@corp.ae' }),
      '[]',
      hashPassword('TempPass123!'),
      1,
      now,
      now,
    )
    const caseLoginRow = q.get(`SELECT * FROM case_logins WHERE id = ?`, caseLoginId)!

    assertCaseLoginAccess(caseLoginRow, asif)
    assertCaseLoginAccess(caseLoginRow, warda)
    assertCaseLoginAccess(caseLoginRow, shabib)
    assertCaseLoginAccess(caseLoginRow, elton)
    assertCaseLoginAccess(caseLoginRow, daniel)
    assert.throws(
      () => assertCaseLoginAccess(caseLoginRow, reshma),
      (e: any) => e?.status === 403,
      'Reshma (ADVISOR) must be blocked (403) from Asif case login',
    )
    assert.equal(filterCaseLoginsForActor([caseLoginRow], reshma).length, 0)

    // Attempt to relax Reshma's DB role permissions via /admin/roles tampering -> must STILL be blocked!
    q.run(`UPDATE roles SET permissions = '"*"' WHERE id = ?`, reshma.role_id)
    const reloadedReshma = loadUser(reshma.id)!
    assert.equal(resolveBwRole(reloadedReshma), 'ADVISOR')
    assert.throws(
      () => assertCaseLoginAccess(caseLoginRow, reloadedReshma),
      (e: any) => e?.status === 403,
      'DB /admin/roles tampering must NEVER relax case_logins isolation for ADVISOR',
    )

    // 5b. Advisor getRecord isolation on agent_commissions
    const partyRec = createRecord(
      getDef('parties'),
      { name: 'Commission Test Client', kind: 'Borrower', phone: '+971500000123' },
      SYSTEM_CTX,
    )
    const caseRec = createRecord(
      getDef('mortgage_cases'),
      {
        client_name: 'Commission Test Client',
        party_id: partyRec.id,
        advisor_id: asif.id,
        property_value_aed: 2000000,
        loan_amount_aed: 1600000,
      },
      SYSTEM_CTX,
    )
    const asifEmpId = q.val<number>(`SELECT id FROM employees WHERE user_id = ? AND deleted_at IS NULL`, asif.id)!
    const commRec = createRecord(
      getDef('agent_commissions'),
      {
        advisor_id: asif.id,
        advisor_name: asif.name,
        employee_id: asifEmpId,
        mortgage_case_id: caseRec.id,
        loan_amount_aed: 1600000,
        gross_commission: 13600,
        advisor_share: 6800,
      },
      SYSTEM_CTX,
    )
    // 5b. Advisor getRecord isolation on mortgage_cases and agent_commissions (even if DB role permissions tampered)
    const asifSeenCase = getRecord(getDef('mortgage_cases'), caseRec.id, { user: asif })
    assert.equal(asifSeenCase.id, caseRec.id, 'Advisor must be able to read own mortgage_case via getRecord')
    assert.throws(
      () => getRecord(getDef('mortgage_cases'), caseRec.id, { user: reshma }),
      (e: any) => e?.status === 404,
      'Advisor must get 404 when calling getRecord on another advisor mortgage_case',
    )
    assert.throws(
      () => getRecord(getDef('mortgage_cases'), caseRec.id, { user: reloadedReshma }),
      (e: any) => e?.status === 404,
      'Tampered DB role must still get 404 on another advisor mortgage_case',
    )

    const asifWithFinance = {
      ...asif,
      permissions: { ...(typeof asif.permissions === 'object' ? asif.permissions : {}), finance: ['view'] },
    }
    const reshmaWithFinance = {
      ...reshma,
      permissions: { ...(typeof reshma.permissions === 'object' ? reshma.permissions : {}), finance: ['view'] },
    }
    const asifSeenComm = getRecord(getDef('agent_commissions'), commRec.id, { user: asifWithFinance })
    assert.equal(asifSeenComm.id, commRec.id, 'Advisor must be able to read own commission record via getRecord when permitted')
    assert.throws(
      () => getRecord(getDef('agent_commissions'), commRec.id, { user: reloadedReshma }),
      (e: any) => e?.status === 403,
      'Tampered DB * role for ADVISOR must still be rejected (403) at module gate on finance',
    )
    assert.throws(
      () => getRecord(getDef('agent_commissions'), commRec.id, { user: reshmaWithFinance }),
      (e: any) => e?.status === 404,
      'Advisor with finance view permission must STILL get 404 when calling getRecord on another advisor agent_commissions row',
    )

    // 6. Legacy Next.js v3 scrypt password hash compatibility + pv fingerprint invalidation
    const plainPw = 'LegacyStaffPass!2026'
    const legacySalt = crypto.randomBytes(16).toString('hex')
    const legacyDigest = crypto.scryptSync(plainPw, legacySalt, 32).toString('hex')
    const legacyHash = `${legacySalt}:${legacyDigest}`

    assert.equal(verifyPassword(plainPw, legacyHash), true, 'verifyPassword must accept legacy Next.js v3 scrypt format')
    assert.equal(verifyPassword('WrongPass!2026', legacyHash), false)

    const swkosHash = hashPassword(plainPw)
    assert.ok(swkosHash.startsWith('scrypt$'), 'hashPassword must emit SWKOS scrypt$ format')
    assert.equal(verifyPassword(plainPw, swkosHash), true)

    // Store legacy hash on Asif and open session -> userFromToken succeeds
    q.run(`UPDATE users SET password_hash = ? WHERE id = ?`, legacyHash, asif.id)
    const sess1 = createSession(asif.id, '127.0.0.1', 'test-agent')
    const validSess1 = userFromToken(sess1.token)
    assert.ok(validSess1 && validSess1.user.id === asif.id, 'Session created with legacy hash must validate')

    // Change password hash -> prior session MUST be invalidated immediately via pv mismatch
    const newHash = hashPassword('RotatedStrongPass!2026')
    assert.notEqual(passwordFingerprint(legacyHash), passwordFingerprint(newHash))
    q.run(`UPDATE users SET password_hash = ? WHERE id = ?`, newHash, asif.id)
    assert.equal(userFromToken(sess1.token), null, 'Password change must invalidate prior sessions via pv mismatch')

    // New sessions work and revokeOtherSessions keeps only the specified session
    const sess2 = createSession(asif.id, '127.0.0.1', 'device-1')
    const sess3 = createSession(asif.id, '127.0.0.1', 'device-2')
    assert.ok(userFromToken(sess2.token))
    assert.ok(userFromToken(sess3.token))
    revokeOtherSessions(asif.id, sessionHash(sess2.token))
    assert.ok(userFromToken(sess2.token), 'Current session must remain valid after revokeOtherSessions')
    assert.equal(userFromToken(sess3.token), null, 'Other sessions must be revoked by revokeOtherSessions')
  })
} finally {
  await pgPubSub.close()
  if (isPg) (testDb as unknown as PgDatabase).dropSchema()
  testDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}

console.log('PASS: Task 3 dual-owner-isolation verified (entity DSL, 24 banks, 60 communities, 40 templates, 9 staff, 2-of-2 quorum, OWNER_PRIVATE_LOCK, case_logins scope, legacy scrypt + pv).')
