/**
 * Betterway Mortgage Broker L.L.C — 7 Corporate Roles × 40 Granular Permissions RBAC Matrix
 *
 * Canonical governance catalog persisted via admin RBAC settings with Owner-only override control.
 */

import type { BwRole } from './bw-staff-access';

export type RbacModuleId =
  | 'crm_cold_calling'
  | 'mortgage_desk_rates'
  | 'case_logins_vault'
  | 'pipeline_disbursal'
  | 'finance_vat'
  | 'owner_hr_governance'
  | 'tools_backups';

export interface RbacModuleDef {
  id: RbacModuleId;
  title: string;
  shortLabel: string;
  description: string;
}

export interface RbacPermissionDef {
  key: string;
  moduleId: RbacModuleId;
  label: string;
  description: string;
  ownerLocked?: boolean;
  defaultRoles: readonly BwRole[];
}

export interface RbacRoleMeta {
  role: BwRole;
  label: string;
  shortLabel: string;
  tier: string;
  scopeSummary: string;
}

export const RBAC_ROLES: readonly RbacRoleMeta[] = [
  {
    role: 'OWNER',
    label: 'Co-Owner / Managing Partner',
    shortLabel: 'Owner',
    tier: 'Tier 1 · Supreme',
    scopeSummary: 'Full sovereignty, 2-of-2 quorum sign-off, VAT consolidation & private fast-track.',
  },
  {
    role: 'OFFICE_ADMIN',
    label: 'Office & System Admin',
    shortLabel: 'Office Admin',
    tier: 'Tier 2 · Admin',
    scopeSummary: 'Daily operations, Master Log proposals, reception attendance & standard accounting.',
  },
  {
    role: 'TEAM_MANAGER',
    label: 'Team Manager (Advisory)',
    shortLabel: 'Team Mgr',
    tier: 'Tier 3 · Mgmt',
    scopeSummary: 'Leads advisory desk, oversees team pipeline, online applications & partner referrals.',
  },
  {
    role: 'OPERATIONS_MANAGER',
    label: 'Operations / Coordination Mgr',
    shortLabel: 'Ops Mgr',
    tier: 'Tier 3 · Mgmt',
    scopeSummary: 'Controls bank logins, valuation orders, FOL tracking, NOC & DLD coordination.',
  },
  {
    role: 'HR_MANAGER',
    label: 'HR & People Manager',
    shortLabel: 'HR Mgr',
    tier: 'Tier 3 · Specialist',
    scopeSummary: 'Manages 360° HR dossiers, UAE visa/EID validity, Hikvision attendance & MOHRE WPS.',
  },
  {
    role: 'IT_MARKETING',
    label: 'IT, Website & Growth',
    shortLabel: 'IT / Mktg',
    tier: 'Tier 3 · Specialist',
    scopeSummary: 'Operates Website Studio CMS, rate showcases, HMAC intake & digital campaigns.',
  },
  {
    role: 'ADVISOR',
    label: 'Mortgage Advisor',
    shortLabel: 'Advisor',
    tier: 'Tier 4 · Frontline',
    scopeSummary: 'Creator-scoped leads, cold calling, eligibility, 3-bank proposals & own case logins.',
  },
] as const;

export const RBAC_MODULES: readonly RbacModuleDef[] = [
  {
    id: 'crm_cold_calling',
    title: '1. CRM & Cold Calling',
    shortLabel: 'CRM & Calls',
    description: 'Permanent BW-REF leads, cold calling lists, PDPL phone masking & routing rules.',
  },
  {
    id: 'mortgage_desk_rates',
    title: '2. Mortgage Desk & Rates',
    shortLabel: 'Mortgage Desk',
    description: 'CBUAE eligibility, 3-bank proposals, live EIBOR rate sheets & demo scenarios.',
  },
  {
    id: 'case_logins_vault',
    title: '3. Case Logins & Vault',
    shortLabel: 'Case Logins',
    description: '18-document CBUAE client vault, bank info sheet submission & coordinator triage.',
  },
  {
    id: 'pipeline_disbursal',
    title: '4. Pipeline & Disbursal',
    shortLabel: 'Pipeline',
    description: '12-step mortgage workflow, valuations, FOLs, DLD transfer & partner referrals.',
  },
  {
    id: 'finance_vat',
    title: '5. Finance & VAT',
    shortLabel: 'Finance & VAT',
    description: 'Bilingual 5% VAT tax invoicing, FTA VAT 201 returns, expenses & 50/50 commissions.',
  },
  {
    id: 'owner_hr_governance',
    title: '6. Owner & HR Governance',
    shortLabel: 'Owner & HR',
    description: '2-of-2 quorum approvals, HNW privacy fast-track, 360° HR dossiers, WPS & RBAC.',
  },
  {
    id: 'tools_backups',
    title: '7. Tools & Backups',
    shortLabel: 'Tools & CMS',
    description: 'Document/Word/PDF studios, Website CMS, Team Meetings & Master Excel backups.',
  },
] as const;

const ALL: readonly BwRole[] = [
  'OWNER',
  'OFFICE_ADMIN',
  'TEAM_MANAGER',
  'OPERATIONS_MANAGER',
  'HR_MANAGER',
  'IT_MARKETING',
  'ADVISOR',
];

export const RBAC_PERMISSIONS: readonly RbacPermissionDef[] = [
  // 1. CRM & Cold Calling (6)
  {
    key: 'crm.leads_view_all',
    moduleId: 'crm_cold_calling',
    label: 'View All Company BW-REF Leads',
    description: 'Access every active lead across all advisors and intake channels.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'crm.leads_create_edit',
    moduleId: 'crm_cold_calling',
    label: 'Create & Edit Leads (Mint BW-REF)',
    description: 'Capture inbound/outbound leads and mint permanent BW-REF numbers.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'IT_MARKETING', 'ADVISOR'],
  },
  {
    key: 'crm.cold_calling_desk',
    moduleId: 'crm_cold_calling',
    label: 'Operate Cold Calling & Follow-Up Desk',
    description: 'Work outbound call sheets, callbacks, remarks, and lead conversion.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'crm.phone_unmask_direct',
    moduleId: 'crm_cold_calling',
    label: 'PDPL Direct Phone Unmask (Audited)',
    description: 'Reveal masked vault contact numbers with mandatory audit justification.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'crm.routing_rules_manage',
    moduleId: 'crm_cold_calling',
    label: 'Configure Lead Routing Rules',
    description: 'Manage round-robin, area-based, and loan-band auto-assignment rules.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER'],
  },
  {
    key: 'crm.bulk_whatsapp_csv_import',
    moduleId: 'crm_cold_calling',
    label: 'Smart Bulk WhatsApp / CSV Lead Import',
    description: 'Parse and batch-import raw WhatsApp drops or CSV sheets into CRM.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'IT_MARKETING'],
  },

  // 2. Mortgage Desk & Rates (6)
  {
    key: 'mortgage.eligibility_run',
    moduleId: 'mortgage_desk_rates',
    label: 'Run CBUAE Eligibility & Stress Engine',
    description: 'Evaluate LTV, DBR, age, and bank-policy eligibility across 24 UAE banks.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'mortgage.proposal_generate',
    moduleId: 'mortgage_desk_rates',
    label: 'Generate 3-Bank Branded Proposals',
    description: 'Build side-by-side 3-bank comparisons with blind-mode export.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'mortgage.policy_overrides',
    moduleId: 'mortgage_desk_rates',
    label: 'Apply Custom Underwriting Policy Overrides',
    description: 'Override stress rate, DBR cap, bonus credit %, or SE turnover multiples.',
    defaultRoles: ['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'mortgage.live_rates_edit',
    moduleId: 'mortgage_desk_rates',
    label: 'Edit Live EIBOR & 24-Bank Rate Sheets',
    description: 'Sync CBUAE EIBOR benchmarks and update fixed/variable lender matrices.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'mortgage.calculators_access',
    moduleId: 'mortgage_desk_rates',
    label: 'Use 12 UAE Mortgage Calculators',
    description: 'Run EMI, DLD fee, buyout, offset, equity release & FX calculators.',
    defaultRoles: ALL,
  },
  {
    key: 'mortgage.demo_scenarios_launch',
    moduleId: 'mortgage_desk_rates',
    label: 'Access 16 Demo Underwriting Scenarios',
    description: 'Review win/rescue/loss underwriting briefs and simulate in Mortgage Desk.',
    defaultRoles: ALL,
  },

  // 3. Case Logins & Vault (6)
  {
    key: 'cases.login_create',
    moduleId: 'case_logins_vault',
    label: 'Open Case Logins & Client Portal Links',
    description: 'Initiate bank submission packs and issue client upload portal tokens.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'cases.login_view_all',
    moduleId: 'case_logins_vault',
    label: 'View All Company Case Logins',
    description: 'Inspect every active case login across all advisors (non-creator scoped).',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'cases.vault_verify_docs',
    moduleId: 'case_logins_vault',
    label: 'Verify / Reject 18-Doc CBUAE Client Vault',
    description: 'Approve KYC, salary, AECB, and property documents for bank dispatch.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
  },
  {
    key: 'cases.bank_mail_dispatch',
    moduleId: 'case_logins_vault',
    label: 'Submit Bank Info Sheets & RM Mail Sync',
    description: 'Log bank application references and sync RM revert emails.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'cases.crm_vault_assign',
    moduleId: 'case_logins_vault',
    label: 'Assign Encrypted CRM Privacy Vault Leads',
    description: 'Allocate masked HNW vault contacts to licensed mortgage advisors.',
    defaultRoles: ['OWNER', 'TEAM_MANAGER'],
  },
  {
    key: 'cases.client_portal_reset',
    moduleId: 'case_logins_vault',
    label: 'Reset Client Portal Access & Credentials',
    description: 'Regenerate borrower portal links and verify PDPL consent flags.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },

  // 4. Pipeline & Disbursal (6)
  {
    key: 'pipeline.stage_advance',
    moduleId: 'pipeline_disbursal',
    label: 'Advance 12-Step Mortgage Pipeline Stages',
    description: 'Move deals from Pre-Approval through Valuation, FOL, DLD & Disbursal.',
    defaultRoles: ['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'pipeline.valuation_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Order & Record Property Valuations',
    description: 'Track panel valuation firms, fees, appraised values, and shortfalls.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
  },
  {
    key: 'pipeline.fol_dld_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Manage FOL, Developer NOC & DLD Transfer',
    description: 'Coordinate final offer letters, NOCs, trustee dates, and manager cheques.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'pipeline.disbursal_close',
    moduleId: 'pipeline_disbursal',
    label: 'Mark Deal Disbursed & Trigger DSA Claim',
    description: 'Finalize disbursal volume and initiate bank DSA invoice generation.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'pipeline.partners_admin',
    moduleId: 'pipeline_disbursal',
    label: 'Approve / Suspend Partner Real Estate Agencies',
    description: 'Administer B2B broker referrals, ORN checks, and partner portal access.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'pipeline.withdrawals_request',
    moduleId: 'pipeline_disbursal',
    label: 'Log Deal Cancellations & Clawbacks',
    description: 'Submit withdrawal reasons and bank clawback notices for owner review.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },

  // 5. Finance & VAT (6)
  {
    key: 'finance.statements_view',
    moduleId: 'finance_vat',
    label: 'View P&L, Cashflow & Ledger Statements',
    description: 'Access brokerage revenue, operating costs, receipts, and payables.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.vat_invoice_issue',
    moduleId: 'finance_vat',
    label: 'Issue Bilingual 5% UAE VAT Tax Invoices',
    description: 'Generate TRN-compliant bank DSA tax invoices and PINT-AE XML.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.vat201_consolidated',
    moduleId: 'finance_vat',
    label: 'Prepare Quarterly FTA VAT 201 Returns',
    description: 'Review Box 1 standard supplies, recoverable input VAT, and net payable.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'finance.expenses_cashbook',
    moduleId: 'finance_vat',
    label: 'Log & Approve Expenses / Petty Cash',
    description: 'Record VAT-recoverable office expenses and attach supplier tax bills.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'finance.commissions_50_50',
    moduleId: 'finance_vat',
    label: 'Calculate & Release 50/50 Advisor Commissions',
    description: 'Compute advisor split statements and partner brokerage payouts.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.bank_reconciliation',
    moduleId: 'finance_vat',
    label: 'Import Bank Statements & Year-End Close',
    description: 'Upload corporate CSV statements and lock closed financial periods.',
    defaultRoles: ['OWNER'],
  },

  // 6. Owner & HR Governance (6)
  {
    key: 'governance.owner_suite',
    moduleId: 'owner_hr_governance',
    label: 'Access Co-Owner Executive Suite',
    description: "Enter Warda's Place / Shabib's Corner private command & KPI matrix.",
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'governance.quorum_2of2',
    moduleId: 'owner_hr_governance',
    label: 'Approve 2-of-2 Dual-Owner Quorum Queues',
    description: 'Sign off on permanent deletions, partner payouts, seals & Master Log.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'governance.hr_360_dossiers',
    moduleId: 'owner_hr_governance',
    label: 'Manage 360° Staff HR Dossiers & Visas',
    description: 'View Emirates ID, visa, passport, RERA/DET expiry & onboarding checklists.',
    defaultRoles: ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'governance.wps_payroll_eosb',
    moduleId: 'owner_hr_governance',
    label: 'Generate MOHRE WPS (.SIF) & EOSB Payroll',
    description: 'Export monthly WPS payroll files and calculate UAE Labour Law gratuity.',
    defaultRoles: ['OWNER', 'HR_MANAGER'],
  },
  {
    key: 'governance.field_gps_monitor',
    moduleId: 'owner_hr_governance',
    label: 'Monitor Live GPS Field Visits & Attendance',
    description: 'Track advisor site visits, Hikvision punches, and Oud Metha geofence.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER'],
  },
  {
    key: 'governance.rbac_audit_manage',
    moduleId: 'owner_hr_governance',
    label: 'Edit Roles, RBAC Matrix & Audit Trail',
    description: 'Provision staff accounts, override role permissions, and inspect audit logs.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },

  // 7. Tools & Backups (4)
  {
    key: 'tools.document_word_pdf_studio',
    moduleId: 'tools_backups',
    label: 'Use Document, Word, PDF/OCR & APL Studios',
    description: 'Generate 40 corporate templates, edit DOCX letters, merge PDFs & export APL.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.website_cms_studio',
    moduleId: 'tools_backups',
    label: 'Manage betterwaymortgages.ae Website Studio',
    description: 'Publish banners, featured rates, HMAC form sync, SEO & public team directory.',
    defaultRoles: ['OWNER', 'IT_MARKETING', 'OFFICE_ADMIN'],
  },
  {
    key: 'tools.meetings_pbx_inside',
    moduleId: 'tools_backups',
    label: 'Host WebRTC Meetings, PBX Calls & Inside Chat',
    description: 'Start video/screen-share rooms, dial via Cloud PBX & manage team channels.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.master_backup_export',
    moduleId: 'tools_backups',
    label: 'Export 17-Sheet Master Excel Backup',
    description: 'Download full SHA-256 verified corporate ledger backup workbook.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
] as const;

export type RbacMatrixState = Record<BwRole, Record<string, boolean>>;

export function buildDefaultRbacMatrix(): RbacMatrixState {
  const out = {} as RbacMatrixState;
  for (const r of RBAC_ROLES) {
    out[r.role] = {};
    for (const p of RBAC_PERMISSIONS) {
      out[r.role][p.key] = p.defaultRoles.includes(r.role);
    }
  }
  return out;
}

export function mergeRbacOverrides(overrides?: Record<string, Record<string, boolean>> | null): RbacMatrixState {
  const base = buildDefaultRbacMatrix();
  if (!overrides || typeof overrides !== 'object') return base;
  for (const r of RBAC_ROLES) {
    const roleOv = overrides[r.role];
    if (!roleOv || typeof roleOv !== 'object') continue;
    for (const p of RBAC_PERMISSIONS) {
      if (r.role === 'OWNER' && p.ownerLocked) {
        base.OWNER[p.key] = true;
        continue;
      }
      if (typeof roleOv[p.key] === 'boolean') {
        base[r.role][p.key] = roleOv[p.key];
      }
    }
  }
  return base;
}
