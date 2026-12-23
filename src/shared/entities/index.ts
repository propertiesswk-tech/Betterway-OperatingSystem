import type { EntityDef, NavGroup } from '../types'
import { platform, MODULE_DEFS } from './platform'
import { masters } from './masters'
import { crm } from './crm'
import { banking } from './banking'
import { mortgage } from './mortgage'
import { disbursal } from './disbursal'
import { partners } from './partners'
import { finance } from './finance'
import { people } from './people'
import { compliance } from './compliance'
import { work } from './work'
import { automation } from './automation'
import { enterprise } from './enterprise'
import { studio } from './studio'
import { website } from './website'

export { MODULE_DEFS }

export const ENTITY_LIST: EntityDef[] = [
  ...platform,
  ...masters,
  ...crm,
  ...banking,
  ...mortgage,
  ...disbursal,
  ...partners,
  ...finance,
  ...people,
  ...compliance,
  ...work,
  ...automation,
  ...enterprise,
  ...studio,
  ...website,
]

// Every main record type accepts Co-Owner-defined custom fields, columns and sections.
for (const e of ENTITY_LIST) {
  if (e.customFields === undefined && !e.child && e.key !== 'custom_fields') {
    e.customFields = true
  }
}

export const ENTITIES: Record<string, EntityDef> = Object.fromEntries(ENTITY_LIST.map(e => [e.key, e]))

export function validateMeta(): string[] {
  const errs: string[] = []
  const seenKeys = new Set<string>()
  for (const e of ENTITY_LIST) {
    if (seenKeys.has(e.key)) errs.push(`Duplicate entity key: ${e.key}`)
    seenKeys.add(e.key)
    const names = new Set<string>()
    for (const f of e.fields) {
      if (names.has(f.name)) errs.push(`${e.key}.${f.name} duplicated`)
      names.add(f.name)
      if (['id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'deleted_at', 'version', 'custom'].includes(f.name)) {
        errs.push(`${e.key}.${f.name} is reserved`)
      }
      if (f.type === 'ref' && !ENTITIES[f.ref!]) errs.push(`${e.key}.${f.name} -> unknown entity ${f.ref}`)
      if (f.type === 'select' && !f.options?.length) errs.push(`${e.key}.${f.name} select without options`)
    }
    for (const c of e.children ?? []) {
      const ce = ENTITIES[c.entity]
      if (!ce) errs.push(`${e.key}.${c.key} child entity ${c.entity} missing`)
      else if (!ce.fields.find(f => f.name === c.fk)) errs.push(`${c.entity}.${c.fk} fk missing`)
    }
    for (const n of e.title) {
      if (!names.has(n) && n !== 'id') errs.push(`${e.key} title field ${n} missing`)
    }
  }
  return errs
}

export const NAV: NavGroup[] = [
  {
    label: 'Dashboard',
    icon: 'LayoutDashboard',
    items: [{ label: 'Dashboard', to: '/', icon: 'LayoutDashboard', module: 'dashboard' }],
  },
  {
    label: 'Mortgage Workflow',
    icon: 'Landmark',
    items: [
      { label: 'Mortgage Cases', to: '/e/mortgage_cases', icon: 'Landmark', module: 'mortgage' },
      { label: 'Bank Submissions', to: '/e/bank_submissions', icon: 'Send', module: 'cases' },
      { label: '3-Bank Proposals', to: '/e/mortgage_proposals', icon: 'FileSpreadsheet', module: 'proposals' },
      { label: 'Client Mandates & KFS', to: '/e/client_mandates', icon: 'FileSignature', module: 'mortgage' },
      { label: 'Bank Consultations', to: '/e/bank_consultations', icon: 'CalendarCheck', module: 'mortgage' },
      { label: 'Valuations', to: '/e/case_valuations', icon: 'Scale', module: 'cases' },
    ],
  },
  {
    label: 'Closing & Disbursal',
    icon: 'FileCheck2',
    items: [
      { label: 'Final Offer Letters (FOL)', to: '/e/fol_records', icon: 'FileCheck', module: 'disbursal' },
      { label: 'Developer Mortgage e-NOCs', to: '/e/developer_nocs', icon: 'FileCheck2', module: 'disbursal' },
      { label: 'DLD Mortgage Filings', to: '/e/dld_mortgage_filings', icon: 'ShieldCheck', module: 'disbursal' },
      { label: "Manager's Cheques", to: '/e/manager_cheques', icon: 'Banknote', module: 'disbursal' },
      { label: 'Fixed Rate Ending', to: '/e/rate_reset_schedules', icon: 'TrendingUp', module: 'mortgage' },
      { label: 'Case Withdrawals', to: '/e/deal_withdrawals', icon: 'RotateCcw', module: 'disbursal' },
    ],
  },
  {
    label: 'CRM & Partners',
    icon: 'Handshake',
    items: [
      { label: 'Clients & Parties', to: '/e/parties', icon: 'Users', module: 'crm' },
      { label: 'Leads', to: '/e/leads', icon: 'UserPlus', module: 'crm' },
      { label: 'Cold Calling', to: '/e/cold_calls', icon: 'PhoneCall', module: 'crm' },
      { label: 'Partner Agencies', to: '/e/partner_agencies', icon: 'Handshake', module: 'partners' },
      { label: 'Partner Referrals', to: '/e/partner_referrals', icon: 'UserCheck', module: 'partners' },
    ],
  },
  {
    label: 'Banks & Masters',
    icon: 'Building2',
    items: [
      { label: '24 UAE Partner Banks', to: '/e/banks', icon: 'Landmark', module: 'masters' },
      { label: 'Bank Rate Matrix', to: '/e/bank_products', icon: 'Percent', module: 'proposals' },
      { label: 'APL Approved Projects', to: '/e/apl_projects', icon: 'Building2', module: 'masters' },
      { label: '60 UAE Communities', to: '/e/communities', icon: 'Map', module: 'masters' },
      { label: 'UAE Developers', to: '/e/developers', icon: 'Building', module: 'masters' },
    ],
  },
  {
    label: 'Accounts & DSA',
    icon: 'ReceiptText',
    items: [
      { label: 'Invoices & Credit Notes', to: '/e/invoices', icon: 'ReceiptText', module: 'finance' },
      { label: 'Advisor DSA Commissions', to: '/e/agent_commissions', icon: 'Percent', module: 'finance' },
      { label: 'Payout Requests (2-of-2)', to: '/e/payout_requests', icon: 'ShieldAlert', module: 'finance' },
      { label: 'Partner Payouts', to: '/e/partner_payouts', icon: 'Banknote', module: 'partners' },
      { label: 'Expense Claims', to: '/e/expenses', icon: 'Wallet', module: 'finance' },
    ],
  },
  {
    label: 'People & Compliance',
    icon: 'Users',
    items: [
      { label: 'Employees', to: '/e/employees', icon: 'Users', module: 'hr' },
      { label: 'Attendance', to: '/e/attendance', icon: 'Clock', module: 'hr' },
      { label: 'Payroll (WPS)', to: '/e/payslips', icon: 'BadgeDollarSign', module: 'hr' },
      { label: 'KYC Checks', to: '/e/kyc_checks', icon: 'ShieldCheck', module: 'compliance' },
      { label: 'goAML Reports', to: '/e/aml_reports', icon: 'ShieldAlert', module: 'compliance' },
    ],
  },
]
