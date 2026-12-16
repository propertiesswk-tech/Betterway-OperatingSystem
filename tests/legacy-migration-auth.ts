import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.BW_DEFAULT_STAFF_PASSWORD = 'BetterwayMigrationPass2026!'
process.env.BW_SESSION_SECRET = 'bw-migration-test-session-secret-2026'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-legacy-mig-'))
const legacyDbPath = path.join(tmpDir, 'legacy-supabase.db')
const targetDbPath = path.join(tmpDir, 'betterway-target.db')
const uploadsDir = path.join(tmpDir, 'uploads')
fs.mkdirSync(uploadsDir, { recursive: true })

const { openDatabase, q, runInDb } = await import('../src/server/db')
const { syncSchema } = await import('../src/server/schema')
const { seedReference } = await import('../src/server/seed')
const {
  consumeStreamTicketWithMeta,
  createSession,
  destroySessionByHash,
  issueStreamTicket,
  loadUser,
} = await import('../src/server/auth')
const { nextSeq } = await import('../src/server/engine')
const { setLocalStorageRootForTests } = await import('../src/server/integrations/storage')
const { buildApp } = await import('../src/server/app')
const { scrubPiiForLlm } = await import('../src/server/lib/pii-shield')
const { engineSequenceKey, migrateLegacySupabase } = await import('../tools/data/migrate-legacy-supabase')

setLocalStorageRootForTests(uploadsDir)

function legacyHashPassword(password: string, salt?: string): string {
  const s = salt || crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, s, 32).toString('hex')
  return `${s}:${hash}`
}

const legacyDb = openDatabase(legacyDbPath)
const targetDb = openDatabase(targetDbPath)

try {
  // Populate legacy public.* fixture DB (unmodified source of truth)
  const legacyOwnerPass = 'LegacyWardaPass2026!'
  const legacyAdvisorPass = 'LegacyAsifPass2026!'
  const legacyOwnerHash = legacyHashPassword(legacyOwnerPass, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  const legacyAdvisorHash = legacyHashPassword(legacyAdvisorPass, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')
  const legacyClientPortalHash = legacyHashPassword('ClientTemp123!', 'cccccccccccccccccccccccccccccccc')

  legacyDb.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      emp_code TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL DEFAULT '',
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'Specialist',
      designation TEXT NOT NULL,
      department TEXT NOT NULL,
      initials TEXT NOT NULL,
      monthly_target_aed REAL NOT NULL DEFAULT 0,
      basic_salary_aed REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE contacts (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      party_type TEXT NOT NULL DEFAULT 'Borrower',
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      nationality TEXT NOT NULL DEFAULT '',
      residency_status TEXT NOT NULL DEFAULT 'expat_resident',
      emirates_id_masked TEXT NOT NULL DEFAULT '',
      passport_masked TEXT NOT NULL DEFAULT '',
      pdpl_consent INTEGER NOT NULL DEFAULT 1,
      assigned_advisor_id TEXT,
      status TEXT NOT NULL DEFAULT 'Active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE leads (
      id TEXT PRIMARY KEY,
      reference_code TEXT UNIQUE NOT NULL,
      received_date_dubai TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      contact_email TEXT NOT NULL DEFAULT '',
      residency TEXT NOT NULL DEFAULT 'Expat resident',
      borrower_profile TEXT NOT NULL DEFAULT 'salaried',
      goal TEXT NOT NULL DEFAULT 'Resale Purchase (Secondary)',
      property_price_aed REAL NOT NULL DEFAULT 2500000,
      monthly_income_aed REAL NOT NULL DEFAULT 45000,
      community TEXT NOT NULL DEFAULT '',
      source_channel TEXT NOT NULL DEFAULT 'Website',
      status TEXT NOT NULL DEFAULT 'New',
      assigned_to TEXT,
      notes TEXT NOT NULL DEFAULT '',
      deleted_soft INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE mortgage_cases (
      id TEXT PRIMARY KEY,
      case_code TEXT UNIQUE NOT NULL,
      lead_id TEXT,
      contact_id TEXT,
      borrower_name TEXT NOT NULL,
      borrower_phone TEXT NOT NULL,
      borrower_email TEXT NOT NULL DEFAULT '',
      nationality TEXT NOT NULL DEFAULT 'UAE Resident',
      residency_status TEXT NOT NULL DEFAULT 'expat_resident',
      borrower_profile TEXT NOT NULL DEFAULT 'salaried',
      mortgage_type TEXT NOT NULL DEFAULT 'Resale Purchase (Secondary)',
      stage_code TEXT NOT NULL DEFAULT '01_ENQUIRY',
      emirate TEXT NOT NULL DEFAULT 'Dubai',
      community TEXT NOT NULL DEFAULT '',
      project_name TEXT NOT NULL DEFAULT '',
      property_price_aed REAL NOT NULL DEFAULT 0,
      requested_loan_aed REAL NOT NULL DEFAULT 0,
      monthly_income_aed REAL NOT NULL DEFAULT 0,
      ltv_pct REAL NOT NULL DEFAULT 80,
      dbr_pct REAL NOT NULL DEFAULT 32,
      primary_bank_key TEXT NOT NULL DEFAULT 'emirates-nbd',
      indicative_rate_pct REAL NOT NULL DEFAULT 3.99,
      dsa_rate_pct REAL NOT NULL DEFAULT 0.85,
      advisor_id TEXT,
      next_action TEXT NOT NULL DEFAULT '',
      deleted_soft INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE case_logins (
      id TEXT PRIMARY KEY,
      ref_id TEXT UNIQUE NOT NULL,
      created_by_user_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL,
      created_by_role TEXT NOT NULL,
      created_date_dubai TEXT NOT NULL,
      source_lead_id TEXT,
      lead_channel TEXT NOT NULL DEFAULT 'Direct',
      pipeline_stage TEXT NOT NULL DEFAULT '04_COLLECT_PAPERS',
      property_details TEXT NOT NULL DEFAULT '{}',
      main_applicant TEXT NOT NULL,
      co_borrower TEXT NOT NULL DEFAULT '{}',
      stage_history TEXT NOT NULL DEFAULT '[]',
      portal_activated INTEGER NOT NULL DEFAULT 0,
      portal_temp_password_hash TEXT NOT NULL,
      portal_password_hash TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE case_login_documents (
      id TEXT PRIMARY KEY,
      case_login_id TEXT NOT NULL,
      owner_role TEXT NOT NULL,
      category TEXT NOT NULL,
      doc_name TEXT NOT NULL,
      mandatory INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'uploaded',
      file_name TEXT,
      file_size_bytes INTEGER,
      mime_type TEXT,
      storage_path TEXT NOT NULL DEFAULT '',
      uploaded_by TEXT,
      uploaded_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE bank_submissions (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      bank_key TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      lender_ref TEXT NOT NULL DEFAULT '',
      product_type TEXT NOT NULL DEFAULT '3Y Fixed',
      rate_pct REAL NOT NULL DEFAULT 3.99,
      loan_amount_aed REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Submitted',
      conditions TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE invoices (
      id TEXT PRIMARY KEY,
      invoice_no TEXT UNIQUE NOT NULL,
      invoice_type TEXT NOT NULL DEFAULT 'BANK_DSA',
      case_id TEXT,
      counterparty_name TEXT NOT NULL,
      counterparty_trn TEXT NOT NULL DEFAULT '',
      subtotal_aed REAL NOT NULL,
      vat_rate_pct REAL NOT NULL DEFAULT 5.0,
      vat_amount_aed REAL NOT NULL,
      total_aed REAL NOT NULL,
      receiving_corporate_iban TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Issued',
      due_date TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE expenses (
      id TEXT PRIMARY KEY,
      expense_date TEXT NOT NULL,
      vendor_name TEXT NOT NULL,
      account_code TEXT NOT NULL DEFAULT '5200',
      description TEXT NOT NULL,
      amount_aed REAL NOT NULL,
      vat_aed REAL NOT NULL DEFAULT 0,
      payment_channel TEXT NOT NULL DEFAULT 'Betterway Corporate Bank Account',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE attendance_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      emp_code TEXT NOT NULL,
      attendance_date_dubai TEXT NOT NULL,
      source TEXT NOT NULL,
      event_kind TEXT NOT NULL,
      dubai_time_str TEXT NOT NULL,
      late_minutes INTEGER NOT NULL DEFAULT 0,
      device_serial TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
  `)

  const now = '2026-12-01T10:00:00Z'
  legacyDb.prepare(
    `INSERT INTO users (id, emp_code, slug, name, email, phone, password_hash, role, designation, department, initials, monthly_target_aed, basic_salary_aed, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run('USR-01', 'BW-001', 'warda', 'Warda Al Mansoori', 'warda@betterwaymortgages.com', '+971501111111', legacyOwnerHash, 'OWNER', 'Managing Partner', 'Executive', 'WM', 0, 25000, now, now)

  legacyDb.prepare(
    `INSERT INTO users (id, emp_code, slug, name, email, phone, password_hash, role, designation, department, initials, monthly_target_aed, basic_salary_aed, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run('USR-07', 'BW-007', 'asif', 'Asif Khan', 'asif@betterwaymortgages.com', '+971502222222', legacyAdvisorHash, 'ADVISOR', 'Mortgage Advisor', 'Advisory', 'AK', 5000000, 12000, now, now)

  legacyDb.prepare(
    `INSERT INTO users (id, emp_code, slug, name, email, phone, password_hash, role, designation, department, initials, monthly_target_aed, basic_salary_aed, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run('USR-99', 'BW-099', 'mike', 'Mike External', 'mike@example-broker.ae', '+971502229999', legacyAdvisorHash, 'Advisor', 'Mortgage Advisor', 'Advisory', 'ME', 2000000, 10000, now, now)

  legacyDb.prepare(
    `INSERT INTO contacts (id, code, full_name, party_type, phone, email, nationality, residency_status, emirates_id_masked, passport_masked, assigned_advisor_id, status, created_at, updated_at)
     VALUES (?, ?, ?, 'Borrower', ?, ?, 'UAE', 'expat_resident', '784-****-***1234-1', 'PP***901', 'USR-07', 'Active', ?, ?)`,
  ).run('CON-001', 'CNT-001', 'Tariq Al Hashimi', '+971503334444', 'tariq@example.ae', now, now)

  legacyDb.prepare(
    `INSERT INTO leads (id, reference_code, received_date_dubai, contact_name, contact_phone, contact_email, residency, borrower_profile, goal, property_price_aed, monthly_income_aed, community, source_channel, status, assigned_to, notes, created_at, updated_at)
     VALUES (?, ?, '2026-11-28', ?, ?, ?, 'Expat resident', 'salaried', 'Resale Purchase', 3200000, 58000, 'Dubai Hills Estate', 'Website', 'Qualified', 'USR-07', 'Migrated lead', ?, ?)`,
  ).run('11111111-1111-4111-8111-111111111111', 'BW-REF-2026-0118', 'Tariq Al Hashimi', '+971503334444', 'tariq@example.ae', now, now)

  legacyDb.prepare(
    `INSERT INTO mortgage_cases (id, case_code, lead_id, contact_id, borrower_name, borrower_phone, borrower_email, mortgage_type, stage_code, community, project_name, property_price_aed, requested_loan_aed, monthly_income_aed, ltv_pct, dbr_pct, primary_bank_key, indicative_rate_pct, dsa_rate_pct, advisor_id, next_action, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Resale Purchase', '05_SUBMIT', 'Dubai Hills Estate', 'Park Heights 1', 3200000, 2560000, 58000, 80, 31.5, 'emirates-nbd', 3.99, 0.85, 'USR-07', 'Await underwriting', ?, ?)`,
  ).run('22222222-2222-4222-8222-222222222222', 'BW-CASE-2026-0055', '11111111-1111-4111-8111-111111111111', 'CON-001', 'Tariq Al Hashimi', '+971503334444', 'tariq@example.ae', now, now)

  legacyDb.prepare(
    `INSERT INTO bank_submissions (id, case_id, bank_key, bank_name, lender_ref, product_type, rate_pct, loan_amount_aed, status, conditions, submitted_at, updated_at)
     VALUES (?, ?, 'emirates-nbd', 'Emirates NBD', 'ENBD-88912', '3Y Fixed', 3.99, 2560000, 'Underwriting', 'Salary certificate verified', ?, ?)`,
  ).run('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', now, now)

  legacyDb.prepare(
    `INSERT INTO case_logins (id, ref_id, created_by_user_id, created_by_name, created_by_role, created_date_dubai, source_lead_id, lead_channel, pipeline_stage, property_details, main_applicant, co_borrower, stage_history, portal_activated, portal_temp_password_hash, created_at, updated_at)
     VALUES (?, ?, 'USR-07', 'Asif Khan', 'ADVISOR', '2026-11-29', '11111111-1111-4111-8111-111111111111', 'Direct', '05_SUBMIT', ?, ?, ?, ?, 0, ?, ?, ?)`,
  ).run(
    'CL-0042',
    'BW-LGN-2026-0042',
    JSON.stringify({ community: 'Dubai Hills Estate', project: 'Park Heights 1', propertyValueAed: 3200000, loanAmountAed: 2560000 }),
    JSON.stringify({ fullName: 'Tariq Al Hashimi', workEmail: 'tariq@company.ae', mobile: '+971503334444' }),
    JSON.stringify({ fullName: 'Salma Al Hashimi', workEmail: 'salma@company.ae', mobile: '+971504445555' }),
    JSON.stringify([{ stage: '04_COLLECT_PAPERS', at: now }]),
    legacyClientPortalHash,
    now,
    now,
  )

  const expectedStoragePath = 'case-logins/BW-LGN-2026-0042/eid-front.pdf'
  legacyDb.prepare(
    `INSERT INTO case_login_documents (id, case_login_id, owner_role, category, doc_name, mandatory, status, file_name, file_size_bytes, mime_type, storage_path, uploaded_by, uploaded_at, notes, created_at)
     VALUES (?, ?, 'main_applicant', 'Identity', 'Emirates ID Front & Back', 1, 'uploaded', 'eid-front.pdf', 142000, 'application/pdf', ?, 'staff', ?, 'Verified PDF', ?)`,
  ).run('CLD-001', 'CL-0042', expectedStoragePath, now, now)

  legacyDb.prepare(
    `INSERT INTO invoices (id, invoice_no, invoice_type, case_id, counterparty_name, counterparty_trn, subtotal_aed, vat_rate_pct, vat_amount_aed, total_aed, receiving_corporate_iban, status, due_date, created_by, created_at)
     VALUES (?, 'BW-INV-2026-0019', 'BANK_DSA', ?, 'Emirates NBD PJSC', '100047892100003', 21760, 5.0, 1088, 22848, 'AE070331234567890123456', 'Issued', '2026-12-30', 'USR-01', ?)`,
  ).run('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', now)

  legacyDb.prepare(
    `INSERT INTO expenses (id, expense_date, vendor_name, account_code, description, amount_aed, vat_aed, payment_channel, created_by, created_at)
     VALUES (?, '2026-11-30', 'DEWA', '5210', 'Oud Metha Office Electricity', 1420, 71, 'Betterway Corporate Bank Account', 'USR-01', ?)`,
  ).run('55555555-5555-4555-8555-555555555555', now)

  legacyDb.prepare(
    `INSERT INTO attendance_events (id, user_id, emp_code, attendance_date_dubai, source, event_kind, dubai_time_str, late_minutes, device_serial, note, created_at)
     VALUES (?, 'USR-07', 'BW-007', '2026-11-30', 'HIKVISION_DOOR', 'CHECK_IN', '08:52', 0, 'HIK-OM-01', 'Morning door check-in', ?)`,
  ).run('66666666-6666-4666-8666-666666666666', now)

  legacyDb.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('eibor_sync_mode', '"cbuae_daily"', 'USR-01', ?)`,
  ).run(now)

  const legacySnapshotBefore = {
    users: legacyDb.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number },
    leads: legacyDb.prepare('SELECT COUNT(*) AS c FROM leads').get() as { c: number },
    caseLogins: legacyDb.prepare('SELECT COUNT(*) AS c FROM case_logins').get() as { c: number },
    docs: legacyDb.prepare('SELECT COUNT(*) AS c FROM case_login_documents').get() as { c: number },
  }

  // Initialize target schema + seed reference data
  await runInDb(targetDb, async () => {
    syncSchema()
    await seedReference()
  })

  // 1. Run migrateLegacySupabase TWICE and verify full idempotency + non-mutation + sequence advance
  const run1 = await migrateLegacySupabase(legacyDb, targetDb)
  const run2 = await migrateLegacySupabase(legacyDb, targetDb)

  assert.equal(run1.ok, true)
  assert.equal(run2.ok, true)

  runInDb(targetDb, () => {
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM leads WHERE lead_no = 'BW-REF-2026-0118'`), 1, 'Lead migration must be idempotent')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM mortgage_cases WHERE case_no = 'BW-CASE-2026-0055'`), 1, 'Mortgage case migration must be idempotent')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM case_logins WHERE ref_id = 'BW-LGN-2026-0042'`), 1, 'Case login migration must be idempotent')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM case_login_documents`), 1, 'Case login documents must not duplicate on re-run')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM bank_submissions WHERE bank_portal_ref = 'ENBD-88912'`), 1, 'Bank submissions must not duplicate on re-run')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM contacts`), 1, 'Contacts must not duplicate on re-run')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM invoices WHERE invoice_no = 'BW-INV-2026-0019'`), 1, 'Invoices must not duplicate on re-run')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM expenses WHERE description = 'Oud Metha Office Electricity'`), 1, 'Expenses must not duplicate on re-run')
    assert.equal(q.val<number>(`SELECT COUNT(*) FROM attendance_events`), 1, 'Attendance events must not duplicate on re-run')

    const migratedDoc = q.get<{ storage_path: string }>(`SELECT storage_path FROM case_login_documents LIMIT 1`)
    assert.equal(migratedDoc?.storage_path, expectedStoragePath, 'storage_path must be preserved verbatim')

    const migratedUser = q.get<{ password_hash: string; email: string }>(`SELECT password_hash, email FROM users WHERE emp_code = 'BW-007' AND deleted_at IS NULL`)
    assert.equal(migratedUser?.password_hash, legacyAdvisorHash, 'Legacy scrypt password hash must be preserved verbatim')
    assert.equal(migratedUser?.email.toLowerCase(), 'advisor1@betterwaymortgages.ae', 'Legacy BW-007 seat must map cleanly to canonical @betterwaymortgages.ae email')

    const nonCanon = q.get<{ role_id: number | null; role_name: string | null }>(
      `SELECT u.role_id, r.name AS role_name FROM users u LEFT JOIN roles r ON r.id = u.role_id WHERE lower(u.email) = 'mike@example-broker.ae'`,
    )
    assert.ok(nonCanon?.role_id, 'Non-canonical migrated staff must receive a non-null seeded role_id')
    assert.equal(nonCanon?.role_name, 'ADVISOR', 'Non-canonical migrated staff role must map cleanly to exact seeded ADVISOR role')

    const pgSeqKey = engineSequenceKey('leads', 'BW-LD-26', true)
    assert.equal(pgSeqKey, 'leads|BW-LD-26{seq}', 'PostgreSQL sequence key must match engine.ts {seq} marker')
    assert.equal(pgSeqKey.includes('\u0000'), false, 'PostgreSQL sequence key must never contain NUL 0x00 bytes')
    assert.equal(engineSequenceKey('leads', 'BW-LD-26', false), 'leads|BW-LD-26\u0000', 'SQLite sequence key preserves NUL delimiter')

    // Sequences must advance past max legacy BW-LGN-2026-0042 (42) and BW-REF-2026-0118 (118)
    const nextCaseLoginSeq = nextSeq('case_logins_2026')
    const nextLeadSeq = nextSeq('leads')
    assert.ok(nextCaseLoginSeq >= 43, `Expected case_logins seq >= 43, got ${nextCaseLoginSeq}`)
    assert.ok(nextLeadSeq >= 119, `Expected leads seq >= 119, got ${nextLeadSeq}`)
  })

  // Confirm legacy source DB untouched
  assert.deepEqual(
    {
      users: legacyDb.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number },
      leads: legacyDb.prepare('SELECT COUNT(*) AS c FROM leads').get() as { c: number },
      caseLogins: legacyDb.prepare('SELECT COUNT(*) AS c FROM case_logins').get() as { c: number },
      docs: legacyDb.prepare('SELECT COUNT(*) AS c FROM case_login_documents').get() as { c: number },
    },
    legacySnapshotBefore,
    'Migration must never mutate legacy public.* source rows',
  )

  // 2. Verify legacy scrypt password hashes authenticate via POST /api/auth/login AND POST /api/v1/auth/login
  await runInDb(targetDb, async () => {
    const app = await buildApp()
    const resMain = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'advisor1@betterwaymortgages.ae', password: legacyAdvisorPass },
    })
    assert.equal(resMain.statusCode, 200, `Legacy scrypt auth failed on /api/auth/login: ${resMain.body}`)
    const bodyMain = JSON.parse(resMain.body)
    assert.equal(bodyMain.user?.email?.toLowerCase(), 'advisor1@betterwaymortgages.ae')

    // Backwards-compatible `.com` login fallback seamlessly authenticates against migrated `.ae` account!
    const resV1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'warda@betterwaymortgages.com', password: legacyOwnerPass },
    })
    assert.equal(resV1.statusCode, 200, `Legacy .com fallback login failed on /api/v1/auth/login: ${resV1.body}`)
    const bodyV1 = JSON.parse(resV1.body)
    assert.equal(bodyV1.user?.email?.toLowerCase(), 'warda@betterwaymortgages.ae')
    await app.close()
  })

  // 3. PDPL PII Shield verification
  const rawPrompt = [
    'Client Emirates ID 784-1990-1234567-1,',
    'IBAN AE070331234567890123456,',
    'Email applicant@example.ae,',
    'Phone +971 50 123 4567,',
    'Passport no: A9876543,',
    'Card 4111-1111-1111-1111,',
    'Loan AED 2,500,000 in Dubai Hills at 75% LTV.',
  ].join(' ')
  const shielded = scrubPiiForLlm(rawPrompt)
  assert.ok(shielded.redactions >= 5, `Expected >=5 PII redactions, got ${shielded.redactions}`)
  assert.equal(shielded.sanitized.includes('784-1990-1234567-1'), false)
  assert.equal(shielded.sanitized.includes('AE070331234567890123456'), false)
  assert.equal(shielded.sanitized.includes('applicant@example.ae'), false)
  assert.equal(shielded.sanitized.includes('+971 50 123 4567'), false)
  assert.equal(shielded.sanitized.includes('4111-1111-1111-1111'), false)
  assert.ok(shielded.sanitized.includes('AED 2,500,000'))
  assert.ok(shielded.sanitized.includes('Dubai Hills'))

  // 4. Cross-instance HMAC/DB single-use SSE streamTicket across two independent DB handles (ECS multi-task)
  const taskADb = openDatabase(targetDbPath)
  const taskBDb = openDatabase(targetDbPath)
  try {
    const ownerRow = runInDb(taskADb, () =>
      q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = 'warda@betterwaymortgages.ae'`),
    )
    assert.ok(ownerRow?.id)
    const ownerUser = runInDb(taskADb, () => loadUser(ownerRow!.id)!)
    const { hash: sessHash } = runInDb(taskADb, () => createSession(ownerUser.id))

    const { ticket } = runInDb(taskADb, () => issueStreamTicket(ownerUser.id, undefined, sessHash))
    assert.ok(ticket.includes('.'), 'Stream ticket must be HMAC-signed (not opaque in-memory hex)')

    const tampered = ticket.slice(0, -1) + (ticket.endsWith('a') ? 'b' : 'a')
    assert.equal(
      runInDb(taskBDb, () => consumeStreamTicketWithMeta(tampered)),
      null,
      'Tampered HMAC stream ticket must be rejected',
    )

    const consumed = runInDb(taskBDb, () => consumeStreamTicketWithMeta(ticket))
    assert.equal(consumed?.user?.id, ownerUser.id, 'Task B must validate HMAC ticket issued by Task A')

    const replay = runInDb(taskADb, () => consumeStreamTicketWithMeta(ticket))
    assert.equal(replay, null, 'Replaying consumed SSE ticket on Task A must return null (DB single-use)')

    const ackRows = runInDb(taskBDb, () =>
      q.val<number>(`SELECT COUNT(*) FROM live_ack_tokens WHERE user_id = ? AND event_id LIKE 'sse:%'`, ownerUser.id),
    )
    assert.ok(Number(ackRows ?? 0) >= 1, 'SSE streamTicket consumption must be tracked in live_ack_tokens')

    // Revoking session on Task B must invalidate fresh ticket on Task A
    const { ticket: ticket2 } = runInDb(taskADb, () => issueStreamTicket(ownerUser.id, undefined, sessHash))
    runInDb(taskBDb, () => destroySessionByHash(sessHash))
    assert.equal(
      runInDb(taskADb, () => consumeStreamTicketWithMeta(ticket2)),
      null,
      'Ticket bound to revoked session must fail DB session check',
    )
  } finally {
    taskADb.close()
    taskBDb.close()
  }

  console.log('ALL LEGACY MIGRATION, AUTH, PII SHIELD & MULTI-TASK SSE TICKET TESTS PASSED!')
} finally {
  legacyDb.close()
  targetDb.close()
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
