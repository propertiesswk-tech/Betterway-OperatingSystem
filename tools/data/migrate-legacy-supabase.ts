import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import type Database from 'better-sqlite3'
import { isPg, mainDb, openDatabase, openPg, PgDatabase, q, runInDb, tx } from '../../src/server/db'
import { syncSchema } from '../../src/server/schema'
import { seedReference } from '../../src/server/seed'
import { nowIso, toCents, todayStr } from '../../src/server/util'
import { normalizeBwEmail } from '../../src/shared/bw-staff-access'

export interface PgQueryable {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>
}

export type LegacySourceDb = Database.Database | PgQueryable
export type BetterwayTargetDb = Database.Database

export interface MigrationSummary {
  ok: true
  counts: {
    users: number
    contacts: number
    leads: number
    mortgage_cases: number
    case_logins: number
    case_login_documents: number
    bank_submissions: number
    invoices: number
    expenses: number
    attendance_events: number
    settings: number
  }
  sequencesAdvanced: Record<string, number>
}

function isPgPoolLike(obj: any): obj is PgQueryable {
  return obj && typeof obj.query === 'function' && typeof obj.prepare !== 'function'
}

/**
 * Strictly read-only query against legacy `public.*` (Postgres/Supabase) or SQLite legacy fixture.
 * Never mutates the source database.
 */
async function readLegacyTable(source: LegacySourceDb, table: string): Promise<Record<string, any>[]> {
  if (!/^[a-z_][a-z0-9_]*$/i.test(table)) throw new Error(`Invalid table name: ${table}`)
  if (isPgPoolLike(source)) {
    try {
      const res = await source.query(`SELECT * FROM "public"."${table}"`)
      return Array.isArray(res?.rows) ? res.rows : []
    } catch {
      return []
    }
  }
  try {
    return source.prepare(`SELECT * FROM "public"."${table}"`).all() as Record<string, any>[]
  } catch {
    try {
      return source.prepare(`SELECT * FROM "${table}"`).all() as Record<string, any>[]
    } catch {
      return []
    }
  }
}

function parseJsonString(raw: unknown, fallback: string): string {
  if (raw === null || raw === undefined) return fallback
  if (typeof raw === 'string') return raw.trim() || fallback
  try {
    return JSON.stringify(raw)
  } catch {
    return fallback
  }
}

function extractTrailingInt(ref: unknown): number {
  const s = String(ref ?? '').trim()
  const m = /(\d+)\s*$/.exec(s)
  return m ? Number(m[1]) : 0
}

function mapLegacyRoleName(legacyRole: unknown): string {
  const up = String(legacyRole ?? '').trim().toUpperCase()
  switch (up) {
    case 'OWNER':
    case 'OFFICE_ADMIN':
    case 'TEAM_MANAGER':
    case 'OPERATIONS_MANAGER':
    case 'HR_MANAGER':
    case 'IT_MARKETING':
    case 'ADVISOR':
      return up
    default:
      return 'ADVISOR'
  }
}

export function engineSequenceKey(entityKey: string, renderedTemplatePrefix: string, pgMode = isPg): string {
  return `${entityKey}|${renderedTemplatePrefix}${pgMode ? '{seq}' : '\u0000'}`
}

function advanceSequence(key: string, minNextMinusOne: number, record: Record<string, number>) {
  if (!Number.isFinite(minNextMinusOne) || minNextMinusOne <= 0) return
  const targetVal = Math.trunc(minNextMinusOne)
  q.run(
    `INSERT INTO sequences(key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = CASE WHEN sequences.value < excluded.value THEN excluded.value ELSE sequences.value END`,
    key,
    targetVal,
  )
  record[key] = Number(q.val<number>(`SELECT value FROM sequences WHERE key = ?`, key) ?? targetVal)
}

/**
 * Idempotently migrates Betterway Mortgages legacy `public.*` data into `betterway.*` (SQLite or PostgreSQL).
 * - Never modifies legacy `public.*` tables
 * - Re-running produces zero duplicate rows
 * - Preserves legacy `scrypt` password hashes (`salt:hex64`) and `storage_path` references verbatim
 * - Advances `sequences` past maximum legacy `BW-LGN-YYYY-*` and `BW-REF-YYYY-*` numbers
 */
export async function migrateLegacySupabase(
  source: LegacySourceDb,
  target: BetterwayTargetDb = mainDb,
): Promise<MigrationSummary> {
  const [
    legacyUsers,
    legacyContacts,
    legacyLeads,
    legacyCases,
    legacyLogins,
    legacyLoginDocs,
    legacySubmissions,
    legacyInvoices,
    legacyExpenses,
    legacyAttendance,
    legacySettings,
  ] = await Promise.all([
    readLegacyTable(source, 'users'),
    readLegacyTable(source, 'contacts'),
    readLegacyTable(source, 'leads'),
    readLegacyTable(source, 'mortgage_cases'),
    readLegacyTable(source, 'case_logins'),
    readLegacyTable(source, 'case_login_documents'),
    readLegacyTable(source, 'bank_submissions'),
    readLegacyTable(source, 'invoices'),
    readLegacyTable(source, 'expenses'),
    readLegacyTable(source, 'attendance_events'),
    readLegacyTable(source, 'app_settings'),
  ])

  const sequencesAdvanced: Record<string, number> = {}

  runInDb(target, () => {
    tx(() => {
      const now = nowIso()

      const roleIdByName = new Map<string, number>()
      for (const r of q.all<{ id: number; name: string }>(`SELECT id, name FROM roles WHERE deleted_at IS NULL`)) {
        roleIdByName.set(r.name.toLowerCase(), Number(r.id))
      }

      const bankIdByCode = new Map<string, number>()
      for (const b of q.all<{ id: number; code: string; name: string }>(`SELECT id, code, name FROM banks WHERE deleted_at IS NULL`)) {
        if (b.code) bankIdByCode.set(b.code.toLowerCase(), Number(b.id))
        if (b.name) bankIdByCode.set(b.name.toLowerCase(), Number(b.id))
      }
      const defaultBankId = q.val<number>(`SELECT id FROM banks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1`) ?? 1

      // 1. Users (preserving legacy scrypt hashes verbatim, upgrading .com corporate emails to .ae)
      const userMap = new Map<string, number>()
      for (const u of legacyUsers) {
        const rawEmail = String(u.email ?? '').trim().toLowerCase()
        if (!rawEmail) continue
        const email = normalizeBwEmail(rawEmail)
        const roleId = roleIdByName.get(mapLegacyRoleName(u.role).toLowerCase()) ?? null
        const existing =
          q.get<{ id: number }>(`SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL`, email) ||
          (u.emp_code
            ? q.get<{ id: number }>(
                `SELECT id FROM users WHERE emp_code IS NOT NULL AND upper(emp_code) = ? AND deleted_at IS NULL`,
                String(u.emp_code).trim().toUpperCase(),
              )
            : undefined)
        let uid: number
        if (existing) {
          q.run(
            `UPDATE users
             SET emp_code = COALESCE(NULLIF(?, ''), emp_code),
                 name = COALESCE(NULLIF(?, ''), name),
                 phone = COALESCE(NULLIF(?, ''), phone),
                 designation = COALESCE(NULLIF(?, ''), designation),
                 password_hash = COALESCE(NULLIF(?, ''), password_hash),
                 role_id = COALESCE(?, role_id),
                 active = ?,
                 updated_at = ?
             WHERE id = ?`,
            u.emp_code || '',
            u.name || '',
            u.phone || '',
            u.designation || '',
            u.password_hash || '',
            roleId,
            u.active === false || u.active === 0 ? 0 : 1,
            now,
            existing.id,
          )
          uid = Number(existing.id)
        } else {
          uid = q.insert(
            `INSERT INTO users(emp_code, name, email, role_id, password_hash, phone, designation, active, must_change_password, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            u.emp_code || null,
            u.name || email,
            email,
            roleId,
            u.password_hash || '',
            u.phone || '',
            u.designation || 'Mortgage Advisor',
            u.active === false || u.active === 0 ? 0 : 1,
            u.created_at || now,
            u.updated_at || now,
          )
        }
        if (u.id) userMap.set(String(u.id), uid)
        if (u.emp_code) userMap.set(String(u.emp_code), uid)
      }

      // Sync employee link by email for attendance / expenses
      const empIdByUserId = new Map<number, number>()
      for (const e of q.all<{ id: number; user_id: number | null; emp_no: string | null }>(
        `SELECT id, user_id, emp_no FROM employees WHERE deleted_at IS NULL`,
      )) {
        if (e.user_id) empIdByUserId.set(Number(e.user_id), Number(e.id))
      }
      const fallbackEmpId = q.val<number>(`SELECT id FROM employees WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1`)

      // 2. Contacts -> parties + contacts (idempotent by code / phone / email)
      const partyMap = new Map<string, number>()
      for (const c of legacyContacts) {
        const code = String(c.code || c.id || '').trim()
        const fullName = String(c.full_name || c.name || 'Borrower').trim()
        const phone = String(c.phone || '').trim()
        const email = String(c.email || '').trim()
        let partyId = code
          ? q.val<number>(`SELECT id FROM parties WHERE code = ? AND deleted_at IS NULL`, code)
          : undefined
        if (!partyId) {
          partyId = q.insert(
            `INSERT INTO parties(code, name, status, is_customer, phone, email, emirates_id, passport_no, advisor_id, created_at, updated_at)
             VALUES (?, ?, 'Active', 1, ?, ?, ?, ?, ?, ?, ?)`,
            code || `LEG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            fullName,
            phone,
            email,
            c.emirates_id_masked || '',
            c.passport_masked || '',
            c.assigned_advisor_id ? userMap.get(String(c.assigned_advisor_id)) ?? null : null,
            c.created_at || now,
            c.updated_at || now,
          )
        }
        const existingContact = q.val<number>(
          `SELECT id FROM contacts WHERE party_id = ? AND lower(name) = lower(?) AND deleted_at IS NULL`,
          partyId,
          fullName,
        )
        if (!existingContact) {
          q.insert(
            `INSERT INTO contacts(name, party_id, designation, email, phone, is_primary, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
            fullName,
            partyId,
            c.party_type || 'Borrower',
            email,
            phone,
            c.created_at || now,
            c.updated_at || now,
          )
        }
        if (c.id) partyMap.set(String(c.id), Number(partyId))
      }

      // Fallback party row for invoices without explicit party
      let fallbackPartyId = q.val<number>(`SELECT id FROM parties WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1`)
      if (!fallbackPartyId && legacyInvoices.length > 0) {
        fallbackPartyId = q.insert(
          `INSERT INTO parties(code, name, status, is_bank_partner, created_at, updated_at)
           VALUES ('LEG-BANK-001', 'UAE Partner Bank', 'Active', 1, ?, ?)`,
          now,
          now,
        )
      }

      // 3. Leads (idempotent by lead_no = reference_code)
      const leadMap = new Map<string, number>()
      let maxLeadRefNum = 0
      for (const l of legacyLeads) {
        const ref = String(l.reference_code || l.id || '').trim()
        if (!ref) continue
        maxLeadRefNum = Math.max(maxLeadRefNum, extractTrailingInt(ref))
        const ownerId = l.assigned_to ? userMap.get(String(l.assigned_to)) ?? null : null
        const existingId = q.val<number>(`SELECT id FROM leads WHERE lead_no = ? AND deleted_at IS NULL`, ref)
        let lid: number
        if (existingId) {
          q.run(
            `UPDATE leads SET status = ?, owner_id = COALESCE(?, owner_id), updated_at = ? WHERE id = ?`,
            l.status || 'New',
            ownerId,
            l.updated_at || now,
            existingId,
          )
          lid = Number(existingId)
        } else {
          lid = q.insert(
            `INSERT INTO leads(lead_no, company, contact_name, email, phone, status, source, owner_id, interest, target_community, property_value_aed, monthly_income_aed, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            ref,
            l.contact_name || 'Mortgage Lead',
            l.contact_name || '',
            l.contact_email || '',
            l.contact_phone || '',
            l.status || 'New',
            l.source_channel || 'Website',
            ownerId,
            l.goal || 'Residential Purchase (Ready)',
            l.community || '',
            toCents(Number(l.property_price_aed || 0)),
            toCents(Number(l.monthly_income_aed || 0)),
            l.notes || '',
            l.created_at || now,
            l.updated_at || now,
          )
        }
        if (l.id) leadMap.set(String(l.id), lid)
      }

      // 4. Mortgage Cases (idempotent by case_no = case_code)
      const caseMap = new Map<string, number>()
      let maxCaseNum = 0
      for (const mc of legacyCases) {
        const caseNo = String(mc.case_code || mc.id || '').trim()
        if (!caseNo) continue
        maxCaseNum = Math.max(maxCaseNum, extractTrailingInt(caseNo))
        const advisorId = mc.advisor_id ? userMap.get(String(mc.advisor_id)) ?? null : null
        const bankId = bankIdByCode.get(String(mc.primary_bank_key || '').toLowerCase()) ?? defaultBankId
        const existingId = q.val<number>(`SELECT id FROM mortgage_cases WHERE case_no = ? AND deleted_at IS NULL`, caseNo)
        let cid: number
        if (existingId) {
          q.run(
            `UPDATE mortgage_cases SET stage = ?, advisor_id = COALESCE(?, advisor_id), updated_at = ? WHERE id = ?`,
            mc.stage_code || '01_ENQUIRY',
            advisorId,
            mc.updated_at || now,
            existingId,
          )
          cid = Number(existingId)
        } else {
          cid = q.insert(
            `INSERT INTO mortgage_cases(case_no, lead_id, party_id, client_name, advisor_id, bank_id, transaction_type, residency, employment_profile, property_value_aed, loan_amount_aed, ltv_pct, assessed_income_aed, dbr_pct, rate_pct, dsa_pct, stage, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            caseNo,
            mc.lead_id ? leadMap.get(String(mc.lead_id)) ?? null : null,
            mc.contact_id ? partyMap.get(String(mc.contact_id)) ?? null : null,
            mc.borrower_name || 'Applicant',
            advisorId,
            bankId,
            mc.mortgage_type || 'Resale Purchase (Secondary)',
            mc.residency_status || 'expat_resident',
            mc.borrower_profile || 'salaried',
            toCents(Number(mc.property_price_aed || 0)),
            toCents(Number(mc.requested_loan_aed || 0)),
            Number(mc.ltv_pct || 80),
            toCents(Number(mc.monthly_income_aed || 0)),
            Number(mc.dbr_pct || 0),
            Number(mc.indicative_rate_pct || 3.99),
            Number(mc.dsa_rate_pct || 0.85),
            mc.stage_code || '01_ENQUIRY',
            mc.next_action || '',
            mc.created_at || now,
            mc.updated_at || now,
          )
        }
        if (mc.id) caseMap.set(String(mc.id), cid)
      }

      // 5. Case Logins & Documents (preserving storage_path & ref_id BW-LGN-2026-* verbatim)
      const caseLoginMap = new Map<string, number>()
      let maxCaseLogin2026Num = 0
      for (const cl of legacyLogins) {
        const refId = String(cl.ref_id || '').trim()
        if (!refId) continue
        if (/BW-LGN-2026-/i.test(refId)) {
          maxCaseLogin2026Num = Math.max(maxCaseLogin2026Num, extractTrailingInt(refId))
        }
        maxCaseNum = Math.max(maxCaseNum, extractTrailingInt(refId))
        const creatorUid = userMap.get(String(cl.created_by_user_id || '')) ?? 1
        const existingId = q.val<number>(`SELECT id FROM case_logins WHERE ref_id = ? AND deleted_at IS NULL`, refId)
        let clId: number
        if (existingId) {
          q.run(
            `UPDATE case_logins SET pipeline_stage = ?, updated_at = ? WHERE id = ?`,
            cl.pipeline_stage || '04_COLLECT_PAPERS',
            cl.updated_at || now,
            existingId,
          )
          clId = Number(existingId)
        } else {
          clId = q.insert(
            `INSERT INTO case_logins(ref_id, created_by_user_id, created_by_name, created_by_role, created_date_dubai, source_lead_id, lead_channel, pipeline_stage, property_details_json, main_applicant_json, co_borrower_json, stage_history_json, portal_temp_password_hash, portal_password_hash, portal_activated, portal_activated_at, portal_last_login_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            refId,
            creatorUid,
            cl.created_by_name || 'Advisor',
            cl.created_by_role || 'ADVISOR',
            cl.created_date_dubai || todayStr(),
            cl.source_lead_id ? leadMap.get(String(cl.source_lead_id)) ?? null : null,
            cl.lead_channel || 'Direct',
            cl.pipeline_stage || '04_COLLECT_PAPERS',
            parseJsonString(cl.property_details, '{}'),
            parseJsonString(cl.main_applicant, '{}'),
            cl.co_borrower ? parseJsonString(cl.co_borrower, '{}') : null,
            parseJsonString(cl.stage_history, '[]'),
            cl.portal_temp_password_hash || '',
            cl.portal_password_hash || null,
            cl.portal_activated ? 1 : 0,
            cl.portal_activated_at || null,
            cl.portal_last_login_at || null,
            cl.created_at || now,
            cl.updated_at || now,
          )
        }
        if (cl.id) caseLoginMap.set(String(cl.id), clId)
      }

      for (const doc of legacyLoginDocs) {
        const mappedLoginId = caseLoginMap.get(String(doc.case_login_id || ''))
        if (!mappedLoginId) continue
        const docKey = String(doc.id || doc.doc_key || `${doc.owner_role}:${doc.doc_name}`).slice(0, 120)
        const existingDoc = q.val<number>(
          `SELECT id FROM case_login_documents WHERE case_login_id = ? AND (doc_key = ? OR (owner_role = ? AND doc_name = ?))`,
          mappedLoginId,
          docKey,
          doc.owner_role,
          doc.doc_name,
        )
        if (!existingDoc) {
          q.insert(
            `INSERT INTO case_login_documents(case_login_id, doc_key, owner_role, category, doc_name, mandatory, status, file_name, file_size_bytes, mime_type, storage_path, uploaded_by, uploaded_at, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            mappedLoginId,
            docKey,
            doc.owner_role || 'main_applicant',
            doc.category || 'Identity',
            doc.doc_name || 'Document',
            doc.mandatory === 0 || doc.mandatory === false ? 0 : 1,
            doc.status || 'pending',
            doc.file_name || null,
            doc.file_size_bytes ?? null,
            doc.mime_type || null,
            doc.storage_path || null,
            doc.uploaded_by || null,
            doc.uploaded_at || null,
            doc.notes || null,
            doc.created_at || now,
            doc.updated_at || now,
          )
        }
      }

      // 6. Bank Submissions (idempotent by submission_no / bank_portal_ref + case)
      for (const sub of legacySubmissions) {
        const mappedCaseId = caseMap.get(String(sub.case_id || ''))
        if (!mappedCaseId) continue
        const portalRef = String(sub.lender_ref || sub.bank_portal_ref || '').trim()
        const subNo = portalRef || `LEG-BSUB-${String(sub.id).slice(0, 12)}`
        const bankId = bankIdByCode.get(String(sub.bank_key || sub.bank_name || '').toLowerCase()) ?? defaultBankId
        const existing = portalRef
          ? q.val<number>(
              `SELECT id FROM bank_submissions WHERE mortgage_case_id = ? AND bank_portal_ref = ? AND deleted_at IS NULL`,
              mappedCaseId,
              portalRef,
            )
          : q.val<number>(`SELECT id FROM bank_submissions WHERE submission_no = ? AND deleted_at IS NULL`, subNo)
        if (!existing) {
          q.insert(
            `INSERT INTO bank_submissions(submission_no, mortgage_case_id, bank_id, bank_name, bank_portal_ref, loan_amount_aed, rate_pct, status, conditions, submitted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            subNo,
            mappedCaseId,
            bankId,
            sub.bank_name || sub.bank_key || 'UAE Bank',
            portalRef,
            toCents(Number(sub.loan_amount_aed || 0)),
            Number(sub.rate_pct || 3.99),
            sub.status || 'Submitted',
            sub.conditions || '',
            sub.submitted_at || now,
            sub.submitted_at || now,
            sub.updated_at || now,
          )
        }
      }

      // 7. Invoices (idempotent by invoice_no)
      for (const inv of legacyInvoices) {
        const invNo = String(inv.invoice_no || '').trim()
        if (!invNo) continue
        const existing = q.val<number>(`SELECT id FROM invoices WHERE invoice_no = ? AND deleted_at IS NULL`, invNo)
        if (!existing) {
          q.insert(
            `INSERT INTO invoices(invoice_no, invoice_type, doc_type, party_id, mortgage_case_id, invoice_date, due_date, currency, ex_rate, reference, status, subtotal, vat_total, total, balance, base_total, created_at, updated_at)
             VALUES (?, ?, 'Tax Invoice', ?, ?, ?, ?, 'AED', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            invNo,
            inv.invoice_type || 'BANK_DSA',
            fallbackPartyId ?? 1,
            inv.case_id ? caseMap.get(String(inv.case_id)) ?? null : null,
            String(inv.created_at || todayStr()).slice(0, 10),
            inv.due_date || null,
            inv.counterparty_name || '',
            inv.status === 'Issued' ? 'Posted' : inv.status || 'Draft',
            toCents(Number(inv.subtotal_aed || 0)),
            toCents(Number(inv.vat_amount_aed || 0)),
            toCents(Number(inv.total_aed || 0)),
            inv.status === 'Paid' ? 0 : toCents(Number(inv.total_aed || 0)),
            toCents(Number(inv.total_aed || 0)),
            inv.created_at || now,
            now,
          )
        }
      }

      // 8. Expenses (idempotent by legacy expense_no)
      for (const ex of legacyExpenses) {
        const expNo = `LEG-EXP-${String(ex.id).slice(0, 18)}`
        const uid = ex.created_by ? userMap.get(String(ex.created_by)) : undefined
        const empId = (uid && empIdByUserId.get(uid)) ?? fallbackEmpId
        if (!empId) continue
        const existing = q.val<number>(`SELECT id FROM expenses WHERE expense_no = ? AND deleted_at IS NULL`, expNo)
        if (!existing) {
          q.insert(
            `INSERT INTO expenses(expense_no, employee_id, expense_date, category, description, amount, vat_amount, status, notes, created_at, updated_at)
             VALUES (?, ?, ?, 'Other', ?, ?, ?, 'Approved', ?, ?, ?)`,
            expNo,
            empId,
            String(ex.expense_date || todayStr()).slice(0, 10),
            ex.description || ex.vendor_name || 'Legacy Expense',
            toCents(Number(ex.amount_aed || 0)),
            toCents(Number(ex.vat_aed || 0)),
            `Vendor: ${ex.vendor_name || ''} · ${ex.payment_channel || ''}`,
            ex.created_at || now,
            now,
          )
        }
      }

      // 9. Attendance Events (idempotent by event_no)
      for (const att of legacyAttendance) {
        const evNo = `LEG-ATT-${String(att.id).slice(0, 18)}`
        const uid = userMap.get(String(att.user_id || '')) ?? 1
        const empId = empIdByUserId.get(uid) ?? fallbackEmpId
        if (!empId) continue
        const existing = q.val<number>(`SELECT id FROM attendance_events WHERE event_no = ? AND deleted_at IS NULL`, evNo)
        if (!existing) {
          q.insert(
            `INSERT INTO attendance_events(event_no, employee_id, user_id, work_date, terminal_type, qr_token_ref, check_in_at, duty_status, late_minutes, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'On Duty', ?, ?, ?, ?)`,
            evNo,
            empId,
            uid,
            String(att.attendance_date_dubai || todayStr()).slice(0, 10),
            att.source === 'HIKVISION_DOOR' ? 'Hikvision Biometric' : att.source === 'OFFICE_QR' ? 'Office Reception QR' : 'Manager Correction',
            att.device_serial || '',
            att.created_at || `${att.attendance_date_dubai || todayStr()}T${att.dubai_time_str || '09:00'}:00+04:00`,
            Number(att.late_minutes || 0),
            att.note || '',
            att.created_at || now,
            now,
          )
        }
      }

      // 10. Settings (idempotent key upsert with legacy_ prefix to avoid clobbering active secrets)
      for (const s of legacySettings) {
        const k = String(s.key || '').trim()
        if (!k) continue
        const targetKey = k.startsWith('legacy_') ? k : `legacy_${k}`
        q.run(
          `INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          targetKey,
          parseJsonString(s.value, 'null'),
        )
      }

      // 11. Advance sequences past max legacy numbers so new records NEVER collide (PG uses '{seq}', SQLite uses '\u0000')
      const targetIsPg = target instanceof PgDatabase || isPg || Boolean((target as any)?.schema)
      advanceSequence('case_logins_2026', maxCaseLogin2026Num, sequencesAdvanced)
      advanceSequence('case_logins', maxCaseLogin2026Num, sequencesAdvanced)
      advanceSequence('leads', maxLeadRefNum, sequencesAdvanced)
      advanceSequence('mortgage_cases', maxCaseNum, sequencesAdvanced)
      const yy = todayStr().slice(2, 4)
      advanceSequence(engineSequenceKey('leads', `BW-LD-${yy}`, targetIsPg), maxLeadRefNum, sequencesAdvanced)
      advanceSequence(engineSequenceKey('mortgage_cases', 'BW-LGN-2026-', targetIsPg), maxCaseLogin2026Num, sequencesAdvanced)
    })
  })

  return {
    ok: true,
    counts: {
      users: legacyUsers.length,
      contacts: legacyContacts.length,
      leads: legacyLeads.length,
      mortgage_cases: legacyCases.length,
      case_logins: legacyLogins.length,
      case_login_documents: legacyLoginDocs.length,
      bank_submissions: legacySubmissions.length,
      invoices: legacyInvoices.length,
      expenses: legacyExpenses.length,
      attendance_events: legacyAttendance.length,
      settings: legacySettings.length,
    },
    sequencesAdvanced,
  }
}

async function runCli() {
  const sourceUrl = process.env.LEGACY_DATABASE_URL || process.env.SOURCE_DATABASE_URL
  const sourceSqlite = process.env.LEGACY_SQLITE_PATH
  if (!sourceUrl && !sourceSqlite) {
    console.error('Set LEGACY_DATABASE_URL (Postgres/Supabase) or LEGACY_SQLITE_PATH to run CLI migration.')
    process.exit(1)
  }

  let source: LegacySourceDb
  let pool: (PgQueryable & { end: () => Promise<void> }) | null = null
  let sqliteSource: Database.Database | null = null
  if (sourceUrl) {
    const req = createRequire(import.meta.url)
    const { Pool } = req('pg') as { Pool: new (opts: { connectionString: string; max: number }) => PgQueryable & { end: () => Promise<void> } }
    pool = new Pool({ connectionString: sourceUrl, max: 3 })
    source = pool
  } else {
    sqliteSource = openDatabase(sourceSqlite!)
    source = sqliteSource
  }

  const target = process.env.DATABASE_URL ? openPg(process.env.PG_SCHEMA || 'betterway') : mainDb
  try {
    await runInDb(target, async () => {
      syncSchema()
      await seedReference()
    })
    const summary = await migrateLegacySupabase(source, target)
    console.log(JSON.stringify(summary, null, 2))
  } finally {
    await pool?.end().catch(() => {})
    sqliteSource?.close()
    target.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch(err => {
    console.error('[migrate-legacy-supabase] Failed:', err instanceof Error ? err.stack || err.message : err)
    process.exit(1)
  })
}
