import crypto from 'node:crypto'
import { config } from './config'
import { isDemoWorkspace, q, tx } from './db'
import { createRecord, getDef, SYSTEM_CTX } from './engine'
import { registerStaffRosterSync } from './auth'
import { nowIso, todayStr } from './util'
import { STARTING_SALARY_AED } from './staff-pay'
import { UAE_BANKS } from '../shared/mortgage/banks'
import { PROPOSAL_BANKS, type LoanProfile } from '../shared/mortgage/proposal-rates'
import { UAE_COMMUNITIES, type Emirate } from '../shared/mortgage/communities'
import { DOCUMENT_STUDIO_TEMPLATES } from '../shared/mortgage/document-studio-templates'
import { BW_ROLE_PERMISSIONS, BW_STAFF_ACCOUNTS, LEGACY_BW_EMAIL_MAP, type BwRole } from '../shared/bw-staff-access'
import {
  BW_COMPANY_ADDRESS,
  BW_COMPANY_EMAIL,
  BW_COMPANY_NAME,
  BW_COMPANY_PHONE,
  BW_DET_LICENCE,
  BW_DUL_NUMBER,
} from '../shared/corporate-footer'
import { STUDIO_CATEGORIES } from '../shared/entities/studio'

const COUNTRIES: Array<[string, string, string, string, string]> = [
  ['AE', 'United Arab Emirates', 'Middle East', 'AED', '+971'],
  ['SA', 'Saudi Arabia', 'Middle East', 'SAR', '+966'],
  ['QA', 'Qatar', 'Middle East', 'QAR', '+974'],
  ['BH', 'Bahrain', 'Middle East', 'BHD', '+973'],
  ['OM', 'Oman', 'Middle East', 'OMR', '+968'],
  ['KW', 'Kuwait', 'Middle East', 'KWD', '+965'],
  ['EG', 'Egypt', 'Middle East', 'EGP', '+20'],
  ['JO', 'Jordan', 'Middle East', 'JOD', '+962'],
  ['LB', 'Lebanon', 'Middle East', 'USD', '+961'],
  ['GB', 'United Kingdom', 'Europe', 'GBP', '+44'],
  ['US', 'United States', 'Americas', 'USD', '+1'],
  ['CA', 'Canada', 'Americas', 'CAD', '+1'],
  ['IN', 'India', 'South Asia', 'INR', '+91'],
  ['PK', 'Pakistan', 'South Asia', 'PKR', '+92'],
  ['CN', 'China', 'Asia Pacific', 'CNY', '+86'],
  ['HK', 'Hong Kong', 'Asia Pacific', 'HKD', '+852'],
  ['SG', 'Singapore', 'Asia Pacific', 'SGD', '+65'],
  ['AU', 'Australia', 'Asia Pacific', 'AUD', '+61'],
  ['DE', 'Germany', 'Europe', 'EUR', '+49'],
  ['FR', 'France', 'Europe', 'EUR', '+33'],
  ['CH', 'Switzerland', 'Europe', 'CHF', '+41'],
  ['IT', 'Italy', 'Europe', 'EUR', '+39'],
  ['ES', 'Spain', 'Europe', 'EUR', '+34'],
  ['NL', 'Netherlands', 'Europe', 'EUR', '+31'],
  ['ZA', 'South Africa', 'Africa', 'ZAR', '+27'],
  ['RU', 'Russia', 'Eurasia', 'RUB', '+7'],
  ['TR', 'Turkey', 'Eurasia', 'TRY', '+90'],
  ['PH', 'Philippines', 'Asia Pacific', 'PHP', '+63'],
]

const CURRENCIES: Array<[string, string, string, number, number]> = [
  ['AED', 'UAE Dirham', 'AED', 1.0, 2],
  ['USD', 'US Dollar', '$', 3.6725, 2],
  ['EUR', 'Euro', '€', 3.98, 2],
  ['GBP', 'British Pound', '£', 4.66, 2],
  ['SAR', 'Saudi Riyal', 'SAR', 0.9793, 2],
  ['INR', 'Indian Rupee', '₹', 0.0435, 2],
  ['CNY', 'Chinese Yuan', '¥', 0.506, 2],
  ['ZAR', 'South African Rand', 'R', 0.201, 2],
]

const VAT_CODES: Array<[string, string, number, string]> = [
  ['SR5', 'UAE Standard Rated 5% (Bank DSA & Advisory)', 5, 'Standard rated'],
  ['ZR0', 'UAE Zero Rated 0% (Exported Advisory)', 0, 'Zero rated'],
  ['EX', 'Exempt (Statutory Fees & Disbursements)', 0, 'Exempt'],
  ['OOS', 'Out of Scope (Non-UAE / Client Pass-Through)', 0, 'Out of scope'],
  ['RC5', 'Reverse Charge 5% (Imported Digital Services)', 5, 'Reverse charge'],
]

const PAYMENT_TERMS: Array<[string, number, string]> = [
  ['Due on receipt', 0, 'Payable immediately upon issuance of tax invoice'],
  ['Net 7 days', 7, 'Standard 7-day settlement'],
  ['Net 15 days', 15, '15-day corporate settlement'],
  ['Net 30 days', 30, 'Standard UAE bank DSA payout cycle (30 days post-disbursal)'],
  ['Net 45 days', 45, 'Extended bank DSA batch settlement'],
  ['On bank disbursal', 0, 'Triggered on DLD mortgage registration and bank funds release'],
]

type CoaSeed = {
  code: string
  name: string
  type: 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense'
  subtype: string
  role?: string
}

const MORTGAGE_COA: CoaSeed[] = [
  { code: '1010', name: 'Petty Cash (AED)', type: 'Asset', subtype: 'Cash' },
  { code: '1020', name: 'Betterway Corporate Bank Account (AED)', type: 'Asset', subtype: 'Bank' },
  { code: '1100', name: 'Bank DSA Commissions Receivable', type: 'Asset', subtype: 'Accounts receivable', role: 'ar_control' },
  { code: '1120', name: 'Partner Brokerage Receivables', type: 'Asset', subtype: 'Accounts receivable' },
  { code: '1200', name: 'VAT Receivable (Input VAT)', type: 'Asset', subtype: 'VAT receivable (input)', role: 'vat_input' },
  { code: '1300', name: 'Prepayments & Office Deposits', type: 'Asset', subtype: 'Current asset' },
  { code: '1400', name: 'Staff Advances & Loans', type: 'Asset', subtype: 'Current asset' },
  { code: '1500', name: 'Office IT & Leasehold Equipment', type: 'Asset', subtype: 'Fixed asset' },
  { code: '1590', name: 'Accumulated Depreciation', type: 'Asset', subtype: 'Accumulated depreciation' },

  { code: '2000', name: 'Accounts & Supplier Payable', type: 'Liability', subtype: 'Accounts payable', role: 'ap_control' },
  { code: '2100', name: 'VAT Payable (Output VAT)', type: 'Liability', subtype: 'VAT payable (output)', role: 'vat_output' },
  { code: '2110', name: 'Advisor Commissions Payable', type: 'Liability', subtype: 'Commission payable', role: 'commission_payable' },
  { code: '2120', name: 'Partner Agency Payouts Payable', type: 'Liability', subtype: 'Current liability' },
  { code: '2200', name: 'Salaries & WPS Payable', type: 'Liability', subtype: 'Payroll', role: 'employee_payable' },
  { code: '2250', name: 'End-of-Service Gratuity Provision (EOSB)', type: 'Liability', subtype: 'Long-term liability' },
  { code: '2300', name: 'Accrued Operating Expenses', type: 'Liability', subtype: 'Current liability' },

  { code: '3000', name: 'Paid-In Share Capital', type: 'Equity', subtype: 'Capital' },
  { code: '3100', name: 'Co-Owners Current Account', type: 'Equity', subtype: 'Capital' },
  { code: '3200', name: 'Retained Earnings', type: 'Equity', subtype: 'Retained earnings', role: 'retained_earnings' },
  { code: '3900', name: 'Opening Balance Equity', type: 'Equity', subtype: 'Capital', role: 'opening_balance' },

  { code: '4000', name: 'Residential Mortgage Bank DSA Revenue', type: 'Income', subtype: 'Operating revenue', role: 'default_revenue' },
  { code: '4100', name: 'Buyout & Refinance Bank DSA Revenue', type: 'Income', subtype: 'Operating revenue' },
  { code: '4200', name: 'Equity Release Bank DSA Revenue', type: 'Income', subtype: 'Operating revenue' },
  { code: '4300', name: 'Commercial & SME Mortgage Advisory Income', type: 'Income', subtype: 'Operating revenue' },
  { code: '4900', name: 'Other Operating Income', type: 'Income', subtype: 'Other income' },

  { code: '5000', name: 'Advisor Commission Share Cost', type: 'Expense', subtype: 'Direct cost', role: 'default_cost' },
  { code: '5100', name: 'Partner Brokerage Referral Payouts', type: 'Expense', subtype: 'Direct cost' },
  { code: '5200', name: 'Bank Valuation & Trustee Disbursements', type: 'Expense', subtype: 'Direct cost' },

  { code: '6000', name: 'Staff Salaries, Allowances & Visas', type: 'Expense', subtype: 'Payroll' },
  { code: '6100', name: 'Office Rent, DEWA & Facilities', type: 'Expense', subtype: 'Operating expense' },
  { code: '6200', name: 'Digital Marketing, Campaigns & Lead Acquisition', type: 'Expense', subtype: 'Operating expense' },
  { code: '6300', name: 'Cloud Infrastructure, Software & Telecoms', type: 'Expense', subtype: 'Operating expense' },
  { code: '6400', name: 'DET Licensing, Compliance & Audit Fees', type: 'Expense', subtype: 'Operating expense' },
  { code: '6500', name: 'Bank Charges & FX Gain / Loss', type: 'Expense', subtype: 'FX gain / loss', role: 'fx_gain_loss' },
  { code: '6900', name: 'Rounding & General Adjustments', type: 'Expense', subtype: 'Operating expense', role: 'rounding' },
]

const ROLE_DESCRIPTIONS: Record<BwRole, string> = {
  OWNER: 'Co-Owner / Managing Director — full sovereign authority & Dual-Owner sign-off',
  OFFICE_ADMIN: 'Office Admin & Compliance Support — broad operations excluding payroll & owner private areas',
  TEAM_MANAGER: 'Head of Mortgages / Team Manager — team pipeline governance & quality supervision',
  OPERATIONS_MANAGER: 'Mortgage Operations Manager — bank desk, valuations, FOL, NOC & DLD closing',
  HR_MANAGER: 'HR & People Operations Manager — employee onboarding, UAE visas, attendance & payroll',
  IT_MARKETING: 'IT Systems & Growth Marketing — website studio, campaigns, partner portals & SEO',
  ADVISOR: 'Licensed Mortgage Advisor — assigned leads, proposals, cases & own case logins',
}

const DEPARTMENTS: Array<{ code: string; name: string }> = [
  { code: 'EXEC', name: 'Executive Leadership' },
  { code: 'ADVISORY', name: 'Mortgage Advisory' },
  { code: 'OPS', name: 'Operations & Bank Desk' },
  { code: 'HR', name: 'Human Resources & Visa Ops' },
  { code: 'ADMIN', name: 'Administration' },
  { code: 'IT', name: 'IT & Growth Marketing' },
  { code: 'FIN', name: 'Finance & DSA Settlement' },
]

function departmentCodeForStaff(department: string): string {
  const lower = department.toLowerCase()
  if (lower.includes('executive') || lower.includes('management')) return 'EXEC'
  if (lower.includes('operation')) return 'OPS'
  if (lower.includes('human') || lower.includes('hr')) return 'HR'
  if (lower.includes('marketing') || lower.includes('it')) return 'IT'
  if (lower.includes('finance')) return 'FIN'
  if (lower.includes('admin')) return 'ADMIN'
  return 'ADVISORY'
}

function initialPasswordForStaff(email: string): { password: string; mustChange: boolean; generated: boolean } {
  // Nobody signs in to the demo account by password: one signs in once and picks a person.
  if (isDemoWorkspace()) return { password: crypto.randomBytes(24).toString('base64url') + 'aA1', mustChange: false, generated: false }
  const e = email.trim().toLowerCase()
  const a = config.accounts
  if (e === a.ownerEmail) return { password: a.ownerPassword, mustChange: a.ownerPasswordGenerated, generated: a.ownerPasswordGenerated }
  if (e === a.owner2Email) return { password: a.owner2Password, mustChange: a.owner2PasswordGenerated, generated: a.owner2PasswordGenerated }
  if (e === a.adminEmail) return { password: a.adminPassword, mustChange: a.adminPasswordGenerated, generated: a.adminPasswordGenerated }
  if (e === a.teamManagerEmail) return { password: a.teamManagerPassword, mustChange: a.teamManagerPasswordGenerated, generated: a.teamManagerPasswordGenerated }
  if (e === a.opsManagerEmail) return { password: a.opsManagerPassword, mustChange: a.opsManagerPasswordGenerated, generated: a.opsManagerPasswordGenerated }
  if (e === a.hrEmail) return { password: a.hrPassword, mustChange: a.hrPasswordGenerated, generated: a.hrPasswordGenerated }
  if (e === a.itMarketingEmail) return { password: a.itMarketingPassword, mustChange: a.itMarketingPasswordGenerated, generated: a.itMarketingPasswordGenerated }
  return { password: a.advisorPassword, mustChange: a.advisorPasswordGenerated, generated: a.advisorPasswordGenerated }
}

function ensureByKey(table: string, keyCol: string, keyVal: string | number, payload: Record<string, any>, entityKey = table): number {
  const existing = q.get<{ id: number }>(`SELECT id FROM ${table} WHERE ${keyCol} = ? AND deleted_at IS NULL`, keyVal)
  if (existing) return existing.id
  return createRecord(getDef(entityKey), payload, SYSTEM_CTX).id
}

function mapCommunityEmirate(emirate: Emirate, name: string): string {
  if (emirate === 'abu-dhabi') return 'Abu Dhabi'
  if (emirate === 'northern') {
    if (name.toLowerCase().includes('sharjah')) return 'Sharjah'
    return 'Ras Al Khaimah'
  }
  return 'Dubai'
}

function inferTemplateKind(title: string): string {
  const lower = title.toLowerCase()
  if (lower.includes('agreement') || lower.includes('nda') || lower.includes('contract')) return 'Agreement'
  if (lower.includes('letter') || lower.includes('noc')) return 'Letter'
  if (lower.includes('certificate')) return 'Certificate'
  if (lower.includes('invoice')) return 'Report'
  if (lower.includes('policy') || lower.includes('consent') || lower.includes('resolution')) return 'Policy'
  if (lower.includes('form') || lower.includes('checklist') || lower.includes('kyc')) return 'Form'
  return 'Document'
}

/**
 * Idempotently upgrades any legacy `@betterwaymortgages.com` owner/staff emails in `users`,
 * `employees`, and `digital_cards` to `@betterwaymortgages.ae` if the target `.ae` address does
 * not already exist. Safe to run repeatedly on both SQLite and PostgreSQL 16 with zero data loss.
 */
export function migrateLegacyBwEmails(): number {
  let migrated = 0
  const now = nowIso()
  const seatByEmpCode = new Map(BW_STAFF_ACCOUNTS.map(s => [s.empCode.toUpperCase(), s.email.toLowerCase()]))
  const legacyUsers = q.all<{ id: number; email: string; emp_code: string | null }>(
    `SELECT id, email, emp_code FROM users WHERE deleted_at IS NULL AND lower(email) LIKE '%@betterwaymortgages.com'`,
  )
  for (const u of legacyUsers) {
    const oldLower = String(u.email || '').trim().toLowerCase()
    const empUpper = String(u.emp_code || '').trim().toUpperCase()
    const target =
      LEGACY_BW_EMAIL_MAP[oldLower] ||
      (empUpper ? seatByEmpCode.get(empUpper) : undefined) ||
      oldLower.replace(/@betterwaymortgages\.com$/i, '@betterwaymortgages.ae')
    if (!target || target === oldLower) continue
    const conflictRow = q.get<{ id: number }>(
      `SELECT id FROM users WHERE lower(email) = ? AND id <> ? AND deleted_at IS NULL`,
      target,
      u.id,
    )
    if (conflictRow) continue
    q.run(`UPDATE users SET email = ?, updated_at = ? WHERE id = ?`, target, now, u.id)
    q.run(
      `UPDATE employees SET email = ?, updated_at = ? WHERE (user_id = ? OR lower(email) = ?) AND deleted_at IS NULL`,
      target,
      now,
      u.id,
      oldLower,
    )
    q.run(
      `UPDATE digital_cards SET email = ?, updated_at = ? WHERE (user_id = ? OR lower(email) = ?) AND deleted_at IS NULL`,
      target,
      now,
      u.id,
      oldLower,
    )
    migrated++
  }
  return migrated
}

/**
 * Ensures all 7 official Betterway roles, 9 staff user accounts, employee rows,
 * and digital business cards exist in PostgreSQL/SQLite. Safe to run repeatedly.
 */
export function syncBwStaffRoster(): void {
  tx(() => {
    migrateLegacyBwEmails()

    const entityId = ensureByKey('legal_entities', 'code', 'BW', {
      code: 'BW',
      name: BW_COMPANY_NAME,
      name_ar: 'بيترواي لوساطة الرهن العقاري ذ.م.م',
      trade_license: BW_DET_LICENCE,
      dul_number: BW_DUL_NUMBER,
      address: BW_COMPANY_ADDRESS,
      base_currency: 'AED',
      is_default: true,
      active: true,
    })

    const branchId = ensureByKey('branches', 'code', 'DXB', {
      code: 'DXB',
      name: 'Dubai Head Office (Umm Hurair 2)',
      address: BW_COMPANY_ADDRESS,
      city: 'Dubai',
      country: 'United Arab Emirates',
      phone: BW_COMPANY_PHONE,
      email: BW_COMPANY_EMAIL,
      legal_entity_id: entityId,
      trade_license: BW_DET_LICENCE,
      dul_number: BW_DUL_NUMBER,
      is_head_office: true,
      active: true,
    })

    const deptIds: Record<string, number> = {}
    for (const d of DEPARTMENTS) {
      deptIds[d.code] = ensureByKey('departments', 'code', d.code, {
        code: d.code,
        name: d.name,
        active: true,
      })
    }

    const roleIds = {} as Record<BwRole, number>
    const roles = Object.keys(BW_ROLE_PERMISSIONS) as BwRole[]
    for (const role of roles) {
      const existing = q.get<{ id: number }>(`SELECT id FROM roles WHERE name = ? AND deleted_at IS NULL`, role)
      if (existing) {
        roleIds[role] = existing.id
      } else {
        roleIds[role] = createRecord(
          getDef('roles'),
          {
            name: role,
            description: ROLE_DESCRIPTIONS[role],
            is_system: true,
            permissions: BW_ROLE_PERMISSIONS[role],
          },
          SYSTEM_CTX,
        ).id
      }
    }

    for (const staff of BW_STAFF_ACCOUNTS) {
      const deptId = deptIds[departmentCodeForStaff(staff.department)] ?? deptIds.ADVISORY
      const roleId = roleIds[staff.role]
      const { password, mustChange: temporary, generated } = initialPasswordForStaff(staff.email)
      // One starting password shared by the whole team is a temporary password too.
      const mustChange = temporary || (config.isProd && password === process.env.BW_DEFAULT_STAFF_PASSWORD?.trim())

      const existingUser = q.get<{ id: number }>(
        `SELECT id FROM users WHERE (lower(email) = ? OR (emp_code IS NOT NULL AND upper(emp_code) = ?)) AND deleted_at IS NULL`,
        staff.email.trim().toLowerCase(),
        staff.empCode.toUpperCase(),
      )
      let userId: number
      if (existingUser) {
        userId = existingUser.id
      } else {
        userId = createRecord(
          getDef('users'),
          {
            emp_code: staff.empCode,
            name: staff.name,
            email: staff.email,
            role_id: roleId,
            branch_id: branchId,
            department_id: deptId,
            work_capacity_points: 40,
            phone: staff.phone,
            designation: staff.designation,
            password,
            active: true,
            must_change_password: mustChange,
          },
          SYSTEM_CTX,
        ).id
        // Logs are kept and read by others, so only an Owner's one-time password is shown, once, to open a new system.
        // Everyone else gets their first password from an Owner in Staff accounts.
        if (config.isProd && generated && staff.role === 'OWNER') {
          console.log(`[Setup] One-time password for ${staff.email}, change it at first sign-in: ${password}`)
        }
      }

      const existingEmp = q.get<{ id: number }>(
        `SELECT id FROM employees WHERE (user_id = ? OR lower(email) = ? OR upper(emp_no) = ?) AND deleted_at IS NULL`,
        userId,
        staff.email.toLowerCase(),
        staff.empCode.toUpperCase(),
      )
      if (!existingEmp) {
        const isMgmt =
          staff.role === 'OWNER' ||
          staff.role === 'OPERATIONS_MANAGER' ||
          staff.role === 'HR_MANAGER' ||
          staff.role === 'OFFICE_ADMIN' ||
          staff.role === 'IT_MARKETING'
        createRecord(
          getDef('employees'),
          {
            emp_no: staff.empCode,
            name: staff.name,
            user_id: userId,
            department_id: deptId,
            designation: staff.designation,
            branch_id: branchId,
            status: 'Active',
            contract_type: 'Limited',
            phone: staff.phone,
            email: staff.email,
            compensation_model: isMgmt ? 'Salaried Management / Operations' : 'Salaried + Commission',
            company_visa_sponsored: true,
            commission_split_company_pct: staff.role === 'ADVISOR' ? 50 : 100,
            commission_split_advisor_pct: staff.role === 'ADVISOR' ? 50 : 0,
            basic_salary: STARTING_SALARY_AED[staff.empCode] ?? 0,
            annual_leave_days: 30,
          },
          SYSTEM_CTX,
        )
      }

      const existingCard = q.get<{ id: number }>(
        `SELECT id FROM digital_cards WHERE (user_id = ? OR slug = ?) AND deleted_at IS NULL`,
        userId,
        staff.slug,
      )
      if (!existingCard) {
        ensureByKey('digital_cards', 'slug', staff.slug, {
          slug: staff.slug,
          user_id: userId,
          full_name: staff.name,
          name_ar: staff.nameAr,
          designation: staff.designation,
          department: staff.department,
          email: staff.email,
          phone: staff.whatsapp || staff.phone,
          linkedin_url: staff.linkedin,
          portrait_url: staff.portraitUrl,
          bio: staff.bio,
          vcard_enabled: true,
          active: true,
        })
      }
    }
  })
}

registerStaffRosterSync(syncBwStaffRoster)

/**
 * Starting partner plans, matching the Agent Protection Pledge: a share of Betterway's
 * bank-paid fee, paid within 14 days of disbursal. Affiliates get the same terms as agents.
 * Created only while no plan exists, so owners can rename, change or archive them freely.
 */
const DEFAULT_PARTNER_PLANS = [
  {
    name: 'RERA Agent Standard',
    audience: 'RERA agents only',
    description: 'Standard terms for RERA agents and agencies.',
  },
  {
    name: 'Affiliate Standard',
    audience: 'Affiliates only',
    description: 'Standard terms for affiliates who introduce buyers without a RERA card.',
  },
] as const

function seedPartnerPlans(): void {
  const existing = q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM partner_plans`)
  if (Number(existing?.n ?? 0) > 0) return
  for (const plan of DEFAULT_PARTNER_PLANS) {
    createRecord(
      getDef('partner_plans'),
      {
        ...plan,
        status: 'Active',
        default_for_new: true,
        payout_model: 'Share of Betterway fee',
        split_pct: 40,
        payout_days: 14,
      },
      SYSTEM_CTX,
    )
  }
}

/**
 * Production-clean idempotent reference seed:
 * Seeds UAE statutory masters (countries, currencies, VAT codes, payment terms,
 * mortgage-native UAE IFRS chart of accounts, charge codes, corporate bank ledger),
 * all 7 roles + 9 Betterway staff accounts/employees/vCards, all 24 UAE partner banks,
 * 12-bank proposal rate matrix products, all 60 UAE freehold communities, and all 40
 * Letters & Templates, plus the starting partner plans. Zero mock mortgage cases or
 * leads are ever created.
 */
export async function seedReference(): Promise<void> {
  syncBwStaffRoster()
  tx(() => seedPartnerPlans())

  tx(() => {
    const rateDate = todayStr()

    for (const [code, name, region, currency, dial] of COUNTRIES) {
      ensureByKey('countries', 'code', code, {
        code,
        name,
        region,
        currency,
        dial_code: dial,
        active: true,
      })
    }

    for (const [code, name, symbol, rate, decimals] of CURRENCIES) {
      ensureByKey('currencies', 'code', code, {
        code,
        name,
        symbol,
        rate,
        rate_date: rateDate,
        decimals,
        active: true,
      })
    }

    const vatIds: Record<string, number> = {}
    for (const [code, name, rate, category] of VAT_CODES) {
      vatIds[code] = ensureByKey('vat_codes', 'code', code, {
        code,
        name,
        rate,
        category,
        active: true,
      })
    }

    for (const [name, days, description] of PAYMENT_TERMS) {
      ensureByKey('payment_terms', 'name', name, {
        name,
        days,
        description,
        active: true,
      })
    }

    const accountIds: Record<string, number> = {}
    for (const acc of MORTGAGE_COA) {
      accountIds[acc.code] = ensureByKey('accounts', 'code', acc.code, {
        code: acc.code,
        name: acc.name,
        type: acc.type,
        subtype: acc.subtype,
        role: acc.role ?? '',
        active: true,
      })
    }

    const serviceItems: Array<{ code: string; name: string; applies: string; group: string; vat: string; inc?: string; cost?: string }> = [
      { code: 'DSA-RES', name: 'Residential Mortgage Bank DSA Commission', applies: 'Revenue only', group: 'Bank DSA Commission', vat: 'SR5', inc: '4000' },
      { code: 'DSA-BUY', name: 'Buyout & Refinance Bank DSA Commission', applies: 'Revenue only', group: 'Bank DSA Commission', vat: 'SR5', inc: '4100' },
      { code: 'DSA-EQ', name: 'Equity Release Bank DSA Commission', applies: 'Revenue only', group: 'Bank DSA Commission', vat: 'SR5', inc: '4200' },
      { code: 'ADV-SME', name: 'Commercial / SME Mortgage Advisory Fee', applies: 'Revenue only', group: 'Advisory & Processing', vat: 'SR5', inc: '4300' },
      { code: 'REF-OUT', name: 'Partner Brokerage Referral Payout', applies: 'Cost only', group: 'Partner Referral', vat: 'SR5', cost: '5100' },
      { code: 'VAL-PASS', name: 'Bank Valuation Fee Disbursement', applies: 'Revenue & cost', group: 'Valuation & Trustee', vat: 'SR5', inc: '4900', cost: '5200' },
      { code: 'DOC-LEG', name: 'Legal Translation, POA & Trustee Handling', applies: 'Revenue & cost', group: 'Documentation', vat: 'EX', inc: '4900', cost: '5200' },
    ]
    for (const item of serviceItems) {
      ensureByKey('charge_codes', 'code', item.code, {
        code: item.code,
        name: item.name,
        applies_to: item.applies,
        group: item.group,
        vat_code_id: vatIds[item.vat],
        income_account_id: item.inc ? accountIds[item.inc] : null,
        cost_account_id: item.cost ? accountIds[item.cost] : null,
        active: true,
      })
    }

    const existingCorpBank = q.get<{ id: number }>(
      `SELECT id FROM bank_accounts WHERE name = ? AND deleted_at IS NULL`,
      'Betterway Corporate Bank Account (AED)',
    )
    if (!existingCorpBank) {
      createRecord(
        getDef('bank_accounts'),
        {
          name: 'Betterway Corporate Bank Account (AED)',
          type: 'Bank',
          bank_name: 'Emirates NBD',
          currency: 'AED',
          gl_account_id: accountIds['1020'],
          active: true,
        },
        SYSTEM_CTX,
      )
    }

    // 24 Official UAE Partner Banks
    const bankIdsByCode: Record<string, number> = {}
    for (const b of UAE_BANKS) {
      bankIdsByCode[b.id] = ensureByKey('banks', 'code', b.id, {
        code: b.id,
        slug: b.slug,
        name: b.name,
        short_name: b.short,
        name_ar: b.nameAr,
        logo: b.logo,
        bank_type: b.type,
        hq: b.hq,
        dsa_rate_pct: b.dsaRatePct,
        indicative_fixed_3y: b.indicativeFixed3Y,
        revert_margin_over_3m: b.revertMarginOver3m,
        floor_pct: b.floorPct,
        processing_fee_pct: b.processingFeePct,
        max_ltv_resident: b.maxLtvResident,
        salary_transfer_required: b.salaryTransferRequired,
        non_resident_supported: b.nonResidentSupported,
        low_doc_supported: b.lowDocSupported,
        handover_supported: b.handoverSupported,
        verified_date: b.verifiedDate,
        note: b.note,
        active: true,
      })
    }

    // 12-Bank Proposal Rate Matrix Products (STL / NSTL / SE_FULL / SE_LOW / NR)
    const profiles: LoanProfile[] = ['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR']
    for (const pb of PROPOSAL_BANKS) {
      const uaeCode = pb.code === 'EIB' ? 'BNK-EI' : `BNK-${pb.code}`
      const bankId = bankIdsByCode[uaeCode]
      if (!bankId) continue
      for (const profile of profiles) {
        const terms = pb.profiles[profile]
        if (!terms) continue
        const productCode = `${pb.code}-${profile}`
        ensureByKey('bank_products', 'product_code', productCode, {
          bank_id: bankId,
          bank_code: pb.code,
          product_code: productCode,
          product_name: `${pb.name} (${profile})`,
          loan_profile: profile,
          rate_type: pb.islamic ? 'Islamic Profit Rate' : terms.fixedMonths ? 'Fixed-to-Revert' : 'Variable (EIBOR)',
          fixed_years: terms.fixedMonths ? Math.round(terms.fixedMonths / 12) : 0,
          fixed_rate_pct: terms.fixedRatePct ?? null,
          revert_margin_pct: terms.followOnMarginPct ?? null,
          floor_rate_pct: terms.floorRatePct ?? null,
          processing_fee_pct: terms.processingFeePct,
          valuation_fee_aed: pb.valuationFeeAed,
          early_settlement_cap_pct: 1,
          life_ins_pct_mo: Number((pb.lifeInsurancePaPct / 12).toFixed(4)),
          property_ins_pct_pa: pb.propertyInsurancePaPct,
          min_salary_aed: terms.minSalaryAed ?? 15000,
          max_ltv_pct: profile === 'NR' ? 60 : 80,
          active: true,
        })
      }
    }

    // 60 Official UAE Freehold Communities
    for (const com of UAE_COMMUNITIES) {
      ensureByKey('communities', 'code', com.slug, {
        code: com.slug,
        name: com.name,
        name_ar: com.nameAr,
        emirate: mapCommunityEmirate(com.emirate, com.name),
        stock_type: com.stock,
        master_developers: com.devs,
        avg_price_sqft: com.avgPsfAed,
        gross_yield_pct: com.grossYieldPct,
        mortgage_demand: com.mortgageDemand,
        image_url: com.image,
        active: true,
      })
    }

    // 40 Official Betterway Letters & Templates
    const allowedCats = new Set(STUDIO_CATEGORIES)
    for (const tpl of DOCUMENT_STUDIO_TEMPLATES) {
      ensureByKey('doc_templates', 'code', tpl.code, {
        code: tpl.code,
        title: tpl.title,
        category: allowedCats.has(tpl.category) ? tpl.category : 'Other',
        category_id: tpl.categoryId,
        stage_tag: tpl.stageTag,
        audience: tpl.audience,
        kind: inferTemplateKind(tpl.title),
        orientation: 'Portrait',
        letterhead: true,
        active: true,
        is_system: true,
        content: tpl.body_template,
      })
    }
  })
}
