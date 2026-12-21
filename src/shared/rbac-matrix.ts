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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'mortgage.live_rates_edit',
    moduleId: 'mortgage_desk_rates',
    label: 'Edit Live EIBOR & 24-Bank Rate Sheets',
    description: 'Sync CBUAE EIBOR benchmarks and update fixed/variable lender matrices.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER'],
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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'pipeline.valuation_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Order & Record Property Valuations',
    description: 'Track panel valuation firms, fees, appraised values, and shortfalls.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
  },
  {
    key: 'pipeline.fol_dld_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Manage FOL, Developer NOC & DLD Transfer',
    description: 'Coordinate final offer letters, NOCs, trustee dates, and manager cheques.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER'],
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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },

  // 6. Owner & HR Governance (6)
  {
    key: 'governance.owner_suite',
    moduleId: 'owner_hr_governance',
    label: 'Access Co-Owner Executive Suite',
    description: 'Enter Co-Owner Executive Suite private command & KPI matrix.',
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
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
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
  {
    key: 'governance.admin_console',
    moduleId: 'owner_hr_governance',
    label: 'View Admin Settings, Master Log & Audit Console',
    description: 'Access administration settings, Master Log proposals, roles overview & change history.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'governance.company_staff_vault',
    moduleId: 'owner_hr_governance',
    label: 'Manage Company & Staff Document Vault',
    description: 'Upload, verify, and track renewals for corporate licences and staff HR documents.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'],
  },

  // 7. Tools, Comms, CMS & Backups (11)
  {
    key: 'tools.document_word_pdf_studio',
    moduleId: 'tools_backups',
    label: 'Use Word Studio, PDF/OCR Tools & Translator',
    description: 'Edit DOCX memos, merge/OCR PDFs, run Arabic translation & utility hubs.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.document_studio_templates',
    moduleId: 'tools_backups',
    label: 'Operate 40-Template Corporate Document Studio',
    description: 'Generate branded Betterway corporate letters, NOCs & letterhead packs.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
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
  {
    key: 'tools.social_media_hub',
    moduleId: 'tools_backups',
    label: 'Use Social Media Hub & Submit Videos / Reels',
    description: 'View team post packs, mark platforms posted & submit reels for approval.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.social_media_manage',
    moduleId: 'tools_backups',
    label: 'Create Social Campaigns & Review Team Submissions',
    description: 'Publish multi-platform team campaigns, review reels & audit compliance matrix.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'tools.ai_copilot',
    moduleId: 'tools_backups',
    label: 'Use Betterway AI Omni-Route Copilot',
    description: 'Run PDPL-shielded UAE mortgage policy Q&A and underwriting structuring copilot.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.academy_access',
    moduleId: 'tools_backups',
    label: 'Access Betterway Mortgage Academy',
    description: 'Watch CBUAE masterclasses, download study decks & take certification quizzes.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.mobile_app_downloads',
    moduleId: 'tools_backups',
    label: 'Access Mobile & Betterway Inside App Downloads',
    description: 'View latest signed Android APK & iOS PWA install links for OS & Inside.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.integrations_manage',
    moduleId: 'tools_backups',
    label: 'Configure Integrations, AI Keys, PBX & Google Workspace',
    description: 'Manage encrypted AI provider keys, Google Workspace SSO, SMTP, WhatsApp & PBX.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'IT_MARKETING'],
  },
] as const;

export const RBAC_PERMISSION_MAP: Readonly<Record<string, RbacPermissionDef>> = Object.fromEntries(
  RBAC_PERMISSIONS.map((p) => [p.key, p]),
);

export type RbacMatrixState = Record<BwRole, Record<string, boolean>>;
export type RbacUserOverrideMap = Record<string, boolean>;
export type RbacPermRequirement = string | readonly string[];

export function buildDefaultRbacMatrix(): RbacMatrixState {
  const out = {} as RbacMatrixState;
  for (const r of RBAC_ROLES) {
    out[r.role] = {};
    for (const p of RBAC_PERMISSIONS) {
      out[r.role][p.key] = r.role === 'OWNER' ? true : p.defaultRoles.includes(r.role);
    }
  }
  return out;
}

export function mergeRbacOverrides(overrides?: Record<string, Record<string, boolean>> | null): RbacMatrixState {
  const base = buildDefaultRbacMatrix();
  if (!overrides || typeof overrides !== 'object') return base;
  for (const r of RBAC_ROLES) {
    if (r.role === 'OWNER') {
      for (const p of RBAC_PERMISSIONS) base.OWNER[p.key] = true;
      continue;
    }
    const roleOv = overrides[r.role];
    if (!roleOv || typeof roleOv !== 'object') continue;
    for (const p of RBAC_PERMISSIONS) {
      if (p.ownerLocked) {
        base[r.role][p.key] = false;
        continue;
      }
      if (typeof roleOv[p.key] === 'boolean') {
        base[r.role][p.key] = roleOv[p.key];
      }
    }
  }
  return base;
}

/**
 * Resolves the live effective RBAC map for a single user:
 * - OWNER always retains full sovereignty (all true).
 * - Non-Owners start from role default, overlay role-level Owner overrides, then overlay per-user Owner overrides.
 * - ownerLocked permissions are ALWAYS false for non-Owners.
 */
export function resolveEffectiveRbac(
  role: BwRole | null | undefined,
  roleOverrides?: Record<string, Record<string, boolean>> | null,
  userOverrides?: RbacUserOverrideMap | null,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!role) {
    for (const p of RBAC_PERMISSIONS) out[p.key] = false;
    return out;
  }
  if (role === 'OWNER') {
    for (const p of RBAC_PERMISSIONS) out[p.key] = true;
    return out;
  }
  const merged = mergeRbacOverrides(roleOverrides);
  const roleMap = merged[role] || {};
  for (const p of RBAC_PERMISSIONS) {
    if (p.ownerLocked) {
      out[p.key] = false;
      continue;
    }
    let allowed = Boolean(roleMap[p.key]);
    if (userOverrides && typeof userOverrides[p.key] === 'boolean') {
      allowed = userOverrides[p.key]!;
    }
    out[p.key] = allowed;
  }
  return out;
}

/**
 * Fail-closed RBAC permission check.
 * Supports either a single permission key or an array of alternative keys (anyOf).
 */
export function canAccessPermission(
  effective: Record<string, boolean> | undefined | null,
  permKey: RbacPermRequirement | undefined,
  isOwner: boolean,
): boolean {
  if (isOwner) return true;
  if (!permKey) return true;
  if (!effective) return false;
  if (Array.isArray(permKey)) {
    if (permKey.length === 0) return true;
    return permKey.some((k) => effective[k] === true);
  }
  return effective[permKey as string] === true;
}

export function getPermissionLabel(permKey: RbacPermRequirement | undefined): string {
  if (!permKey) return 'Owner Access Policy';
  const keys = Array.isArray(permKey) ? permKey : [permKey];
  const labels = keys
    .map((k) => RBAC_PERMISSION_MAP[k]?.label || k)
    .filter(Boolean);
  return labels.join(' or ');
}

/**
 * Maps every entity ledger key (`/e/:entity` & `/api/e/:entity`) to its exact RBAC permission(s).
 */
export const ENTITY_PERMISSIONS: Readonly<Record<string, RbacPermRequirement>> = {
  // CRM & Cold Calling
  leads: ['crm.leads_create_edit', 'crm.leads_view_all'],
  contacts: ['crm.leads_create_edit', 'crm.leads_view_all'],
  parties: ['crm.leads_create_edit', 'crm.leads_view_all'],
  opportunities: ['crm.leads_create_edit', 'crm.leads_view_all'],
  cold_calls: 'crm.cold_calling_desk',
  lead_routing_rules: 'crm.routing_rules_manage',

  // Mortgage Workflow & Case Logins
  mortgage_cases: ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'],
  bank_submissions: ['cases.login_create', 'cases.login_view_all'],
  mortgage_proposals: ['mortgage.proposal_generate', 'cases.login_view_all'],
  client_mandates: ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  bank_consultations: ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  contracts: ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  rate_reset_schedules: ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  case_valuations: ['pipeline.valuation_manage', 'pipeline.stage_advance'],
  developer_nocs: ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  dld_mortgage_filings: ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  fol_records: ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  manager_cheques: ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  deal_withdrawals: 'pipeline.withdrawals_request',

  // Partner Real Estate Agencies
  partner_agencies: 'pipeline.partners_admin',
  partner_referrals: 'pipeline.partners_admin',
  partner_payouts: 'pipeline.partners_admin',
  // Plans hold payout terms: Owners and Office Admin only.
  partner_plans: 'finance.commissions_50_50',
  partner_announcements: 'pipeline.partners_admin',
  partner_resources: 'pipeline.partners_admin',

  // Finance, Accounting & Compliance
  invoices: 'finance.vat_invoice_issue',
  custom_invoices: 'finance.vat_invoice_issue',
  receipts: 'finance.statements_view',
  bills: 'finance.statements_view',
  payments: 'finance.statements_view',
  payout_requests: 'finance.statements_view',
  expenses: 'finance.expenses_cashbook',
  agent_commissions: 'finance.commissions_50_50',
  commission_payments: 'finance.commissions_50_50',
  kyc_checks: ['finance.statements_view', 'governance.admin_console'],
  aml_reports: ['finance.statements_view', 'governance.admin_console'],
  compliance_cases: ['finance.statements_view', 'governance.admin_console'],
  corporate_governance_items: ['finance.statements_view', 'governance.admin_console'],

  // HR & People
  employees: 'governance.hr_360_dossiers',
  positions: 'governance.hr_360_dossiers',
  attendance: 'governance.hr_360_dossiers',
  leave_requests: 'governance.hr_360_dossiers',
  immigration_cases: 'governance.hr_360_dossiers',
  employee_warnings: 'governance.hr_360_dossiers',
  payslips: 'governance.wps_payroll_eosb',

  // Website & Social
  website_offers: 'tools.website_cms_studio',
  website_banners: 'tools.website_cms_studio',
  campaigns: ['tools.website_cms_studio', 'tools.social_media_manage'],
  social_campaigns: 'tools.social_media_manage',
  case_study_scenarios: 'tools.website_cms_studio',

  // Masters & Reference Banks
  banks: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'mortgage.live_rates_edit', 'governance.admin_console'],
  bank_products: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'mortgage.live_rates_edit', 'governance.admin_console'],
  apl_projects: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'governance.admin_console'],
  communities: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'governance.admin_console'],
  developers: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'governance.admin_console'],

  // Document Studio
  doc_templates: 'tools.document_studio_templates',
  generated_docs: 'tools.document_studio_templates',
};

/**
 * Maps legacy engine module keys (`crm`, `finance`, `website`, `partners`, `hr`, etc.) to
 * non-ownerLocked RBAC permission keys so Owner per-user/role overrides seamlessly unlock
 * `can(user, module, action)` on backend CRUD & domain handlers.
 */
export const MODULE_TO_RBAC_PERMS: Readonly<Record<string, readonly string[]>> = {
  crm: ['crm.leads_view_all', 'crm.leads_create_edit', 'crm.cold_calling_desk', 'crm.routing_rules_manage'],
  mortgage: ['mortgage.eligibility_run', 'mortgage.proposal_generate', 'mortgage.policy_overrides', 'pipeline.stage_advance'],
  proposals: ['mortgage.proposal_generate', 'mortgage.live_rates_edit'],
  cases: ['cases.login_create', 'cases.login_view_all', 'cases.vault_verify_docs', 'cases.bank_mail_dispatch'],
  disbursal: ['pipeline.stage_advance', 'pipeline.valuation_manage', 'pipeline.fol_dld_manage', 'pipeline.disbursal_close', 'pipeline.withdrawals_request'],
  partners: ['pipeline.partners_admin'],
  finance: ['finance.statements_view', 'finance.vat_invoice_issue', 'finance.expenses_cashbook', 'finance.commissions_50_50', 'finance.bank_reconciliation'],
  compliance: ['finance.statements_view', 'governance.admin_console'],
  hr: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb', 'governance.field_gps_monitor', 'governance.company_staff_vault'],
  documents: ['tools.document_studio_templates', 'tools.document_word_pdf_studio'],
  website: ['tools.website_cms_studio'],
  campaigns: ['tools.website_cms_studio', 'tools.social_media_manage'],
  reports: ['finance.statements_view', 'pipeline.disbursal_close', 'cases.login_view_all'],
  ai: ['tools.ai_copilot'],
  admin: ['governance.admin_console', 'tools.master_backup_export'],
  masters: ['mortgage.live_rates_edit', 'governance.admin_console'],
};

/**
 * Maps EVERY Sidebar & App Launcher navigation item ID to its required RBAC permission(s).
 * Items omitted here (`home`, `sb-pin-home`, `sb-pin-my-team`, `profile`, `my-work`, `customise-ui`, `search`, `portal`, `partner-portal`)
 * are personal/public workspace essentials always available to authenticated staff.
 */
export const NAV_ITEM_PERMISSIONS: Readonly<Record<string, RbacPermRequirement>> = {
  // Pinned sidebar items
  'sb-pin-owner': 'governance.owner_suite',
  'sb-pin-cold-calling': 'crm.cold_calling_desk',
  'sb-pin-mortgage-desk': ['mortgage.eligibility_run', 'mortgage.proposal_generate'],
  'sb-pin-deals-board': ['pipeline.stage_advance', 'cases.login_view_all'],
  'sb-pin-case-logins': ['cases.login_create', 'cases.login_view_all'],
  'sb-pin-inside': 'tools.meetings_pbx_inside',

  // CRM & Leads
  'sb-crm-cold-calling': 'crm.cold_calling_desk',
  'sb-crm-followups': 'crm.cold_calling_desk',
  'sb-crm-ledger': ['crm.leads_create_edit', 'crm.leads_view_all'],
  'sb-crm-leads': ['crm.leads_create_edit', 'crm.leads_view_all'],
  'sb-crm-contacts': ['crm.leads_create_edit', 'crm.leads_view_all'],
  'sb-crm-client-vault': ['cases.crm_vault_assign', 'cases.vault_verify_docs'],
  'sb-crm-my-deals': ['pipeline.stage_advance', 'cases.login_create'],
  'sb-crm-whatsapp': ['crm.leads_create_edit', 'crm.cold_calling_desk'],
  'sb-crm-email': ['crm.leads_create_edit', 'cases.bank_mail_dispatch'],
  'sb-crm-opportunities': ['crm.leads_create_edit', 'crm.leads_view_all'],
  'sb-crm-lead-routing': 'crm.routing_rules_manage',

  // Mortgage Workflow
  'sb-mw-advisor-desk': ['mortgage.eligibility_run', 'crm.cold_calling_desk'],
  'sb-mw-pipeline': ['pipeline.stage_advance', 'cases.login_view_all'],
  'sb-mw-mortgage-desk': ['mortgage.eligibility_run', 'mortgage.proposal_generate'],
  'sb-mw-case-logins': ['cases.login_create', 'cases.login_view_all'],
  'sb-mw-mandate-kfs': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-consultations': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-pre-approvals': ['mortgage.proposal_generate', 'cases.login_view_all'],
  'sb-mw-form-f': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-valuations': ['pipeline.valuation_manage', 'pipeline.stage_advance'],
  'sb-mw-noc': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-dld-transfer': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-fol': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-rate-reset': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-manager-cheques': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-partners': 'pipeline.partners_admin',
  'sb-mw-refunds': 'pipeline.withdrawals_request',

  // Operations & Owner
  'sb-op-owner': 'governance.owner_suite',
  'sb-op-decisions': 'governance.quorum_2of2',
  'sb-op-owner-suite': 'governance.owner_suite',
  'sb-op-dashboard': ['cases.login_view_all', 'pipeline.stage_advance', 'finance.statements_view', 'governance.hr_360_dossiers', 'tools.website_cms_studio'],
  'sb-op-team-today': ['governance.field_gps_monitor', 'cases.login_view_all'],
  'sb-op-delete-requests': ['governance.quorum_2of2', 'pipeline.fol_dld_manage'],
  'sb-op-calendar': ['pipeline.stage_advance', 'cases.login_create', 'tools.meetings_pbx_inside'],
  'sb-op-inside': 'tools.meetings_pbx_inside',
  'sb-op-work-automations': ['governance.admin_console', 'crm.routing_rules_manage'],
  'sb-op-team-hr': ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'],
  'sb-op-positions': 'governance.hr_360_dossiers',
  'sb-op-reception-qr': ['governance.hr_360_dossiers', 'governance.admin_console'],
  'sb-op-digital-cards': ['crm.leads_create_edit', 'governance.hr_360_dossiers', 'tools.website_cms_studio'],
  'sb-op-meetings': 'tools.meetings_pbx_inside',
  'sb-op-social-media': 'tools.social_media_hub',
  'sb-op-field-visits': ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'],
  'sb-op-website-studio': 'tools.website_cms_studio',
  'sb-op-partner-agents': 'pipeline.partners_admin',
  'sb-op-company-records': ['finance.statements_view', 'governance.admin_console'],
  'sb-op-company-vault': ['governance.company_staff_vault', 'governance.hr_360_dossiers', 'governance.admin_console'],
  'sb-op-onboarding-kits': [],

  // Accounts & Compliance
  'sb-ac-expenses': 'finance.expenses_cashbook',
  'sb-ac-invoices': 'finance.vat_invoice_issue',
  'sb-ac-invoice-studio': 'finance.vat_invoice_issue',
  'sb-ac-receipts': 'finance.statements_view',
  'sb-ac-commissions': 'finance.commissions_50_50',
  'sb-ac-bills': 'finance.statements_view',
  'sb-ac-payments': 'finance.statements_view',
  'sb-ac-bank-matching': 'finance.bank_reconciliation',
  'sb-ac-pnl-vat': 'finance.vat201_consolidated',
  'sb-ac-doc-studio': 'tools.document_studio_templates',
  'sb-ac-files-esign': ['finance.statements_view', 'cases.vault_verify_docs', 'governance.hr_360_dossiers'],
  'sb-ac-kyc-aml': ['finance.statements_view', 'governance.admin_console'],

  // Tools & Settings
  'sb-ts-utilities': ['tools.document_word_pdf_studio', 'tools.master_backup_export'],
  'sb-ts-calculators': 'mortgage.calculators_access',
  'sb-ts-academy': 'tools.academy_access',
  'sb-ts-demo': 'mortgage.demo_scenarios_launch',
  'sb-ts-word': 'tools.document_word_pdf_studio',
  'sb-ts-pdf-ocr': 'tools.document_word_pdf_studio',
  'sb-ts-translator': 'tools.document_word_pdf_studio',
  'sb-ts-ai': 'tools.ai_copilot',
  'sb-ts-mobile': 'tools.mobile_app_downloads',
  'sb-ts-lists': ['crm.leads_create_edit', 'tools.document_word_pdf_studio'],
  'sb-ts-company-settings': 'governance.admin_console',
  'sb-ts-roles': 'governance.admin_console',
  'sb-ts-integrations': 'tools.integrations_manage',
  'sb-ts-backups': 'tools.master_backup_export',
  'sb-ts-audit': 'governance.admin_console',
  'sb-ts-sections': 'governance.admin_console',
  'sb-ts-onboarding-kits': [],

  // Launcher BW_NAV IDs
  'advisor-desk': ['mortgage.eligibility_run', 'crm.cold_calling_desk'],
  'mortgage-desk': ['mortgage.eligibility_run', 'mortgage.proposal_generate'],
  coordinator: ['cases.login_create', 'cases.login_view_all'],
  pipeline: ['pipeline.stage_advance', 'cases.login_view_all'],
  sales: ['pipeline.disbursal_close', 'pipeline.stage_advance'],
  calculators: 'mortgage.calculators_access',
  demo: 'mortgage.demo_scenarios_launch',
  academy: 'tools.academy_access',
  deals: ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'],
  leads: ['crm.leads_create_edit', 'crm.leads_view_all'],
  contacts: ['crm.leads_create_edit', 'crm.leads_view_all'],
  properties: ['mortgage.calculators_access', 'mortgage.eligibility_run', 'governance.admin_console'],
  'bank-products': ['mortgage.calculators_access', 'mortgage.eligibility_run', 'mortgage.live_rates_edit'],
  owner: 'governance.owner_suite',
  decisions: 'governance.quorum_2of2',
  'owner-suite': 'governance.owner_suite',
  dashboard: ['cases.login_view_all', 'pipeline.stage_advance', 'finance.statements_view', 'governance.hr_360_dossiers', 'tools.website_cms_studio'],
  command: ['governance.field_gps_monitor', 'cases.login_view_all'],
  market: ['mortgage.calculators_access', 'mortgage.eligibility_run'],
  whatsapp: ['crm.leads_create_edit', 'crm.cold_calling_desk'],
  email: ['crm.leads_create_edit', 'cases.bank_mail_dispatch'],
  chat: 'tools.meetings_pbx_inside',
  inside: 'tools.meetings_pbx_inside',
  studio: 'tools.document_studio_templates',
  documents: ['finance.statements_view', 'cases.vault_verify_docs', 'governance.hr_360_dossiers'],
  'documents-tools': 'tools.document_word_pdf_studio',
  commissions: 'finance.commissions_50_50',
  expenses: 'finance.expenses_cashbook',
  invoices: 'finance.vat_invoice_issue',
  payments: 'finance.statements_view',
  'invoice-designer': 'finance.vat_invoice_issue',
  compliance: ['finance.statements_view', 'governance.admin_console'],
  reports: ['finance.statements_view', 'pipeline.disbursal_close', 'cases.login_view_all'],
  'master-log': 'governance.admin_console',
  'recycle-bin': ['governance.quorum_2of2', 'pipeline.fol_dld_manage'],
  withdrawals: 'governance.quorum_2of2',
  team: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'],
  'company-vault': ['governance.company_staff_vault', 'governance.hr_360_dossiers', 'governance.admin_console'],
  'field-duty': ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'],
  'field-live': 'governance.field_gps_monitor',
  'reception-qr': ['governance.hr_360_dossiers', 'governance.admin_console'],
  'digital-cards': ['crm.leads_create_edit', 'governance.hr_360_dossiers', 'tools.website_cms_studio'],
  warnings: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'],
  calendar: ['pipeline.stage_advance', 'cases.login_create', 'tools.meetings_pbx_inside'],
  website: 'tools.website_cms_studio',
  partners: 'pipeline.partners_admin',
  'crm-hub': ['crm.leads_create_edit', 'crm.leads_view_all'],
  'crm-vault': ['cases.crm_vault_assign', 'crm.phone_unmask_direct'],
  'my-deals': ['pipeline.stage_advance', 'cases.login_create'],
  'cold-calling': 'crm.cold_calling_desk',
  ai: 'tools.ai_copilot',
  utilities: ['tools.document_word_pdf_studio', 'tools.master_backup_export'],
  word: 'tools.document_word_pdf_studio',
  translator: 'tools.document_word_pdf_studio',
  automations: ['governance.admin_console', 'crm.routing_rules_manage'],
  lists: ['crm.leads_create_edit', 'tools.document_word_pdf_studio'],
  sections: 'governance.admin_console',
  'mobile-apps': 'tools.mobile_app_downloads',
  'onboarding-kits': [],
  'social-media': 'tools.social_media_hub',
  integrations: 'tools.integrations_manage',
  'admin-users': 'governance.admin_console',
  'admin-settings': 'governance.admin_console',
  'admin-audit': 'governance.admin_console',
  'admin-backup': 'tools.master_backup_export',

  // Quick-Create items
  'qc-eligibility': ['mortgage.eligibility_run', 'mortgage.proposal_generate'],
  'qc-lead': 'crm.leads_create_edit',
  'qc-deal': ['pipeline.stage_advance', 'cases.login_create'],
  'qc-case-login': 'cases.login_create',
  'qc-studio': 'tools.document_studio_templates',
};

/**
 * Longest-prefix route permission catalog for live React Router `<RbacRouteGuard>`.
 */
export const ROUTE_PERMISSIONS: ReadonlyArray<{ prefix: string; permission: RbacPermRequirement }> = [
  // Owner-locked executive desks
  { prefix: '/owner-suite', permission: 'governance.owner_suite' },
  { prefix: '/owner', permission: 'governance.owner_suite' },
  { prefix: '/decisions', permission: 'governance.quorum_2of2' },
  { prefix: '/withdrawals', permission: 'governance.quorum_2of2' },

  // Admin governance routes
  { prefix: '/admin/backup', permission: 'tools.master_backup_export' },
  { prefix: '/admin/integrations', permission: 'tools.integrations_manage' },
  { prefix: '/admin/roles', permission: 'governance.admin_console' },
  { prefix: '/admin/users', permission: 'governance.admin_console' },
  { prefix: '/admin/settings', permission: 'governance.admin_console' },
  { prefix: '/admin/audit', permission: 'governance.admin_console' },
  { prefix: '/admin/sections', permission: 'governance.admin_console' },
  { prefix: '/roles', permission: 'governance.admin_console' },
  { prefix: '/master-log', permission: 'governance.admin_console' },
  { prefix: '/recycle-bin', permission: ['governance.quorum_2of2', 'pipeline.fol_dld_manage'] },
  { prefix: '/sections', permission: 'governance.admin_console' },
  { prefix: '/sidebar', permission: 'governance.admin_console' },

  // CRM & Cold Calling
  { prefix: '/cold-calling', permission: 'crm.cold_calling_desk' },
  { prefix: '/crm-vault', permission: ['cases.crm_vault_assign', 'crm.phone_unmask_direct'] },
  { prefix: '/client-vault', permission: ['cases.crm_vault_assign', 'cases.vault_verify_docs'] },
  { prefix: '/crm-hub', permission: ['crm.leads_create_edit', 'crm.leads_view_all'] },
  { prefix: '/crm', permission: ['crm.leads_create_edit', 'crm.leads_view_all'] },
  { prefix: '/my-deals', permission: ['pipeline.stage_advance', 'cases.login_create'] },
  { prefix: '/whatsapp', permission: ['crm.leads_create_edit', 'crm.cold_calling_desk'] },
  { prefix: '/email', permission: ['crm.leads_create_edit', 'cases.bank_mail_dispatch'] },

  // Mortgage Desk & Calculators
  { prefix: '/advisor-desk', permission: ['mortgage.eligibility_run', 'crm.cold_calling_desk'] },
  { prefix: '/mortgage-desk', permission: ['mortgage.eligibility_run', 'mortgage.proposal_generate'] },
  { prefix: '/coordinator', permission: ['cases.login_create', 'cases.login_view_all'] },
  { prefix: '/pipeline', permission: ['pipeline.stage_advance', 'cases.login_view_all'] },
  { prefix: '/sales-disbursal', permission: ['pipeline.disbursal_close', 'pipeline.stage_advance'] },
  { prefix: '/sales', permission: ['pipeline.disbursal_close', 'pipeline.stage_advance'] },
  { prefix: '/calculators', permission: 'mortgage.calculators_access' },
  { prefix: '/demo-scenarios', permission: 'mortgage.demo_scenarios_launch' },
  { prefix: '/demo', permission: 'mortgage.demo_scenarios_launch' },
  { prefix: '/market', permission: ['mortgage.calculators_access', 'mortgage.eligibility_run'] },
  { prefix: '/partner-agents', permission: 'pipeline.partners_admin' },
  { prefix: '/partners', permission: 'pipeline.partners_admin' },

  // Finance, Accounting & Compliance
  { prefix: '/finance/bank-import', permission: 'finance.bank_reconciliation' },
  { prefix: '/finance/year-end', permission: 'finance.vat201_consolidated' },
  { prefix: '/expenses', permission: 'finance.expenses_cashbook' },
  { prefix: '/commissions', permission: 'finance.commissions_50_50' },
  { prefix: '/invoice-designer', permission: 'finance.vat_invoice_issue' },
  { prefix: '/compliance', permission: ['finance.statements_view', 'governance.admin_console'] },
  { prefix: '/reports', permission: ['finance.statements_view', 'pipeline.disbursal_close', 'cases.login_view_all'] },
  { prefix: '/dashboard', permission: ['cases.login_view_all', 'pipeline.stage_advance', 'finance.statements_view', 'governance.hr_360_dossiers', 'tools.website_cms_studio'] },
  { prefix: '/command-center', permission: ['governance.field_gps_monitor', 'cases.login_view_all'] },
  { prefix: '/command', permission: ['governance.field_gps_monitor', 'cases.login_view_all'] },

  // HR, Team & Field
  { prefix: '/company-vault', permission: ['governance.company_staff_vault', 'governance.hr_360_dossiers', 'governance.admin_console'] },
  { prefix: '/hr/wps', permission: 'governance.wps_payroll_eosb' },
  { prefix: '/team', permission: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'] },
  { prefix: '/warnings', permission: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'] },
  { prefix: '/field-live', permission: 'governance.field_gps_monitor' },
  { prefix: '/field-duty', permission: ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'] },
  { prefix: '/reception-qr', permission: ['governance.hr_360_dossiers', 'governance.admin_console'] },
  { prefix: '/digital-cards', permission: ['crm.leads_create_edit', 'governance.hr_360_dossiers', 'tools.website_cms_studio'] },
  { prefix: '/calendar', permission: ['pipeline.stage_advance', 'cases.login_create', 'tools.meetings_pbx_inside'] },

  // Tools, CMS, Social, AI, Academy, Comms
  { prefix: '/studio', permission: 'tools.document_studio_templates' },
  { prefix: '/documents-tools', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/document-tools', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/bank-forms', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/documents', permission: ['finance.statements_view', 'cases.vault_verify_docs', 'governance.hr_360_dossiers'] },
  { prefix: '/utilities/word', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/word-studio', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/word', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/translator', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/utilities', permission: ['tools.document_word_pdf_studio', 'tools.master_backup_export'] },
  { prefix: '/website-studio', permission: 'tools.website_cms_studio' },
  { prefix: '/website', permission: 'tools.website_cms_studio' },
  { prefix: '/social-media', permission: 'tools.social_media_hub' },
  { prefix: '/meetings', permission: 'tools.meetings_pbx_inside' },
  { prefix: '/chat', permission: 'tools.meetings_pbx_inside' },
  { prefix: '/inside', permission: 'tools.meetings_pbx_inside' },
  { prefix: '/ai-training', permission: 'tools.academy_access' },
  { prefix: '/academy', permission: 'tools.academy_access' },
  { prefix: '/ai', permission: 'tools.ai_copilot' },
  { prefix: '/mobile-apps', permission: 'tools.mobile_app_downloads' },
  { prefix: '/integrations', permission: 'tools.integrations_manage' },
  { prefix: '/automations', permission: ['governance.admin_console', 'crm.routing_rules_manage'] },
  { prefix: '/lists', permission: ['crm.leads_create_edit', 'tools.document_word_pdf_studio'] },
];

const ALWAYS_ALLOWED_PREFIXES = [
  '/',
  '/home',
  '/my-team',
  '/onboarding-kits',
  '/profile',
  '/my-work',
  '/customise-ui',
  '/search',
  '/login',
  '/forgot-password',
  '/reset-password',
  '/accept-invite',
  '/privacy',
  '/get-app',
  '/app',
  '/get-inside',
  '/qr-approve',
  '/portal',
  '/partner-portal',
  '/kiosk',
  '/card',
] as const;

function matchesRoutePrefix(pathname: string, prefix: string): boolean {
  if (prefix === '/') return pathname === '/';
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Evaluates whether a route pathname is permitted under the user's live effective RBAC permissions.
 * Uses longest-prefix matching across `ROUTE_PERMISSIONS` and entity-level matching on `/e/:entity`.
 */
export function canAccessRoutePath(
  pathname: string,
  effective: Record<string, boolean> | undefined | null,
  isOwner: boolean,
): { allowed: boolean; requiredPermission?: string; requiredLabel?: string } {
  if (isOwner) return { allowed: true };
  const clean = String(pathname || '/').split('?')[0]!.replace(/\/+$/, '') || '/';

  for (const openPrefix of ALWAYS_ALLOWED_PREFIXES) {
    if (matchesRoutePrefix(clean, openPrefix)) {
      return { allowed: true };
    }
  }

  // Dynamic entity routes: /e/:entity...
  if (clean.startsWith('/e/')) {
    const entityKey = clean.slice(3).split('/')[0] || '';
    const entPerm = ENTITY_PERMISSIONS[entityKey];
    if (entPerm) {
      const ok = canAccessPermission(effective, entPerm, false);
      if (!ok) {
        const primary = Array.isArray(entPerm) ? entPerm[0] : (entPerm as string);
        return {
          allowed: false,
          requiredPermission: primary,
          requiredLabel: getPermissionLabel(entPerm),
        };
      }
      return { allowed: true };
    }
  }

  // Longest-prefix match across ROUTE_PERMISSIONS
  let bestMatch: { prefix: string; permission: RbacPermRequirement } | null = null;
  for (const entry of ROUTE_PERMISSIONS) {
    if (matchesRoutePrefix(clean, entry.prefix)) {
      if (!bestMatch || entry.prefix.length > bestMatch.prefix.length) {
        bestMatch = entry;
      }
    }
  }

  if (!bestMatch) return { allowed: true };
  const ok = canAccessPermission(effective, bestMatch.permission, false);
  if (ok) return { allowed: true };
  const primary = Array.isArray(bestMatch.permission) ? bestMatch.permission[0] : (bestMatch.permission as string);
  return {
    allowed: false,
    requiredPermission: primary,
    requiredLabel: getPermissionLabel(bestMatch.permission),
  };
}

export interface PermittedDeskSummary {
  id: string;
  label: string;
  path: string;
}

export interface PermittedFolderSummary {
  id: string;
  title: string;
  deskCount: number;
  desks: PermittedDeskSummary[];
}

const CANONICAL_SIDEBAR_CATALOG: ReadonlyArray<{
  id: string;
  title: string;
  items: ReadonlyArray<{ id: string; label: string; path: string; ownerOnly?: boolean; nonOwnerOnly?: boolean }>;
}> = [
  {
    id: 'pinned',
    title: 'Pinned',
    items: [
      { id: 'sb-pin-owner', label: 'Owner Home', path: '/owner', ownerOnly: true },
      { id: 'sb-pin-home', label: 'Home', path: '/home', nonOwnerOnly: true },
      { id: 'sb-pin-my-team', label: 'My Team', path: '/my-team' },
      { id: 'sb-pin-cold-calling', label: 'Cold Calling', path: '/cold-calling' },
      { id: 'sb-pin-mortgage-desk', label: 'Mortgage Desk', path: '/mortgage-desk' },
      { id: 'sb-pin-deals-board', label: '12-Step Deals Board', path: '/pipeline' },
      { id: 'sb-pin-case-logins', label: 'Case Logins', path: '/coordinator' },
      { id: 'sb-pin-inside', label: 'Betterway Inside', path: '/inside' },
    ],
  },
  {
    id: 'crm_leads',
    title: 'CRM & Leads',
    items: [
      { id: 'sb-crm-cold-calling', label: 'Cold Calling', path: '/cold-calling' },
      { id: 'sb-crm-followups', label: 'Follow-Ups', path: '/cold-calling/followups' },
      { id: 'sb-crm-ledger', label: 'CRM & Ref # Ledger', path: '/crm' },
      { id: 'sb-crm-leads', label: 'Leads', path: '/e/leads' },
      { id: 'sb-crm-contacts', label: 'Contacts', path: '/e/contacts' },
      { id: 'sb-crm-client-vault', label: 'Client Vault', path: '/client-vault' },
      { id: 'sb-crm-my-deals', label: 'My Assigned Deals', path: '/my-deals' },
      { id: 'sb-crm-whatsapp', label: 'WhatsApp', path: '/whatsapp' },
      { id: 'sb-crm-email', label: 'Email', path: '/email' },
      { id: 'sb-crm-opportunities', label: 'Opportunities', path: '/e/opportunities' },
      { id: 'sb-crm-lead-routing', label: 'Lead Routing', path: '/e/lead_routing_rules' },
    ],
  },
  {
    id: 'mortgage_workflow',
    title: 'Mortgage Workflow',
    items: [
      { id: 'sb-mw-advisor-desk', label: 'Advisor Desk', path: '/advisor-desk' },
      { id: 'sb-mw-pipeline', label: '12-Step Deals Board', path: '/pipeline' },
      { id: 'sb-mw-mortgage-desk', label: 'Mortgage Desk', path: '/mortgage-desk' },
      { id: 'sb-mw-case-logins', label: 'Case Logins', path: '/coordinator' },
      { id: 'sb-mw-mandate-kfs', label: 'Mandate & KFS', path: '/e/client_mandates' },
      { id: 'sb-mw-consultations', label: 'Consultations', path: '/e/bank_consultations' },
      { id: 'sb-mw-pre-approvals', label: 'Pre-Approvals', path: '/e/mortgage_proposals' },
      { id: 'sb-mw-form-f', label: 'Form F', path: '/e/contracts' },
      { id: 'sb-mw-valuations', label: 'Valuations', path: '/e/case_valuations' },
      { id: 'sb-mw-noc', label: 'NOC', path: '/e/developer_nocs' },
      { id: 'sb-mw-dld-transfer', label: 'DLD Transfer', path: '/e/dld_mortgage_filings' },
      { id: 'sb-mw-fol', label: 'FOL', path: '/e/fol_records' },
      { id: 'sb-mw-rate-reset', label: 'Rate-Reset', path: '/e/rate_reset_schedules' },
      { id: 'sb-mw-manager-cheques', label: 'Manager Cheques', path: '/e/manager_cheques' },
      { id: 'sb-mw-partners', label: 'Partners', path: '/partners' },
      { id: 'sb-mw-refunds', label: 'Refunds', path: '/e/deal_withdrawals' },
    ],
  },
  {
    id: 'operations_owner',
    title: 'Operations & Owner',
    items: [
      { id: 'sb-op-owner', label: 'Owner Home', path: '/owner', ownerOnly: true },
      { id: 'sb-op-decisions', label: 'Decisions', path: '/decisions', ownerOnly: true },
      { id: 'sb-op-owner-suite', label: 'Owner Suite', path: '/owner-suite', ownerOnly: true },
      { id: 'sb-op-dashboard', label: 'Dashboard', path: '/dashboard' },
      { id: 'sb-op-team-today', label: 'Team Today', path: '/command' },
      { id: 'sb-op-delete-requests', label: 'Delete Requests', path: '/recycle-bin' },
      { id: 'sb-op-calendar', label: 'Calendar', path: '/calendar' },
      { id: 'sb-op-inside', label: 'Betterway Inside', path: '/inside' },
      { id: 'sb-op-work-automations', label: 'Betterway Work & Automations', path: '/automations' },
      { id: 'sb-op-team-hr', label: 'Team & HR 360°', path: '/team' },
      { id: 'sb-op-positions', label: 'Positions & Teams', path: '/e/positions' },
      { id: 'sb-op-company-vault', label: 'Company & Staff Vault', path: '/company-vault' },
      { id: 'sb-op-onboarding-kits', label: 'Onboarding & Brand Kits', path: '/onboarding-kits' },
      { id: 'sb-op-reception-qr', label: 'Reception QR & Poster', path: '/reception-qr' },
      { id: 'sb-op-digital-cards', label: 'Digital Business Cards', path: '/digital-cards' },
      { id: 'sb-op-meetings', label: 'Team Meetings', path: '/meetings' },
      { id: 'sb-op-social-media', label: 'Social Media Hub', path: '/social-media' },
      { id: 'sb-op-field-visits', label: 'Field Visits GPS', path: '/field-duty' },
      { id: 'sb-op-website-studio', label: 'Website Studio', path: '/website-studio' },
      { id: 'sb-op-partner-agents', label: 'Partner Agents', path: '/partner-agents' },
      { id: 'sb-op-company-records', label: 'Company Records', path: '/e/corporate_governance_items' },
    ],
  },
  {
    id: 'accounts_compliance',
    title: 'Accounts & Compliance',
    items: [
      { id: 'sb-ac-expenses', label: 'Expenses & Petty Cash', path: '/expenses' },
      { id: 'sb-ac-invoices', label: 'Tax Invoices & PINT AE', path: '/e/invoices' },
      { id: 'sb-ac-invoice-studio', label: 'Bilingual Invoice Studio', path: '/invoice-designer' },
      { id: 'sb-ac-receipts', label: 'Receipts', path: '/e/receipts' },
      { id: 'sb-ac-commissions', label: '50/50 Commissions', path: '/commissions' },
      { id: 'sb-ac-bills', label: 'Bills', path: '/e/bills' },
      { id: 'sb-ac-payments', label: 'Payments', path: '/e/payments' },
      { id: 'sb-ac-bank-matching', label: 'Bank Matching', path: '/finance/bank-import' },
      { id: 'sb-ac-pnl-vat', label: 'P&L & UAE VAT 201', path: '/finance/year-end' },
      { id: 'sb-ac-doc-studio', label: 'Document Studio', path: '/studio' },
      { id: 'sb-ac-files-esign', label: 'All Files & E-Signatures', path: '/documents' },
      { id: 'sb-ac-kyc-aml', label: 'KYC / AML / CBUAE Compliance', path: '/compliance' },
    ],
  },
  {
    id: 'tools_settings',
    title: 'Tools & Settings',
    items: [
      { id: 'sb-ts-onboarding-kits', label: 'Onboarding & Brand Kits', path: '/onboarding-kits' },
      { id: 'sb-ts-utilities', label: 'Utility Tools', path: '/utilities' },
      { id: 'sb-ts-calculators', label: '12 Mortgage Calculators', path: '/calculators' },
      { id: 'sb-ts-academy', label: 'Mortgage Academy', path: '/academy' },
      { id: 'sb-ts-demo', label: '16 Niche Demo Scenarios', path: '/demo-scenarios' },
      { id: 'sb-ts-word', label: 'Word Studio', path: '/word-studio' },
      { id: 'sb-ts-pdf-ocr', label: 'PDF / Image / OCR Tools', path: '/document-tools' },
      { id: 'sb-ts-bank-forms', label: 'Bank Forms & PDF Editor', path: '/bank-forms' },
      { id: 'sb-ts-translator', label: 'Translator', path: '/translator' },
      { id: 'sb-ts-search', label: 'Unified Search', path: '/search' },
      { id: 'sb-ts-ai', label: 'In-House AI', path: '/ai' },
      { id: 'sb-ts-mobile', label: 'Mobile Apps', path: '/mobile-apps' },
      { id: 'sb-ts-customise', label: 'Customise UI', path: '/customise-ui' },
      { id: 'sb-ts-lists', label: 'Custom Lists', path: '/lists' },
      { id: 'sb-ts-company-settings', label: 'Company Settings', path: '/admin/settings' },
      { id: 'sb-ts-roles', label: '40-Permission Roles & Access', path: '/admin/roles' },
      { id: 'sb-ts-integrations', label: 'Integrations', path: '/integrations' },
      { id: 'sb-ts-backups', label: 'Backups & 17-Sheet Excel', path: '/admin/backup' },
      { id: 'sb-ts-audit', label: 'Change History', path: '/admin/audit' },
      { id: 'sb-ts-sections', label: 'Sections & Menu', path: '/sections' },
    ],
  },
];

export function resolvePermittedSidebarFolders(
  effective: Record<string, boolean>,
  isOwner: boolean,
): PermittedFolderSummary[] {
  return CANONICAL_SIDEBAR_CATALOG.map((folder) => {
    const desks = folder.items
      .filter((item) => {
        if (item.ownerOnly) return isOwner;
        if (item.nonOwnerOnly) return !isOwner;
        if (isOwner) return true;
        const reqPerm = NAV_ITEM_PERMISSIONS[item.id];
        return canAccessPermission(effective, reqPerm, false);
      })
      .map((item) => ({ id: item.id, label: item.label, path: item.path }));
    return {
      id: folder.id,
      title: folder.title,
      deskCount: desks.length,
      desks,
    };
  }).filter((f) => f.deskCount > 0);
}
