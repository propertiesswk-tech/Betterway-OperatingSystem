/**
 * Betterway Mortgage Broker L.L.C — 7 Corporate Roles × Granular Permissions RBAC Matrix
 *
 * The access policy is fixed here, in code. Nothing saved in the database can add or remove access: a person's role
 * decides their department, and the department decides what they open, in the OS and in the phone app alike.
 */

import type { BwRole } from './bw-staff-access';
import { SIDEBAR_CATALOG } from './sidebar-catalog';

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
    label: 'Co-Owner',
    shortLabel: 'Owner',
    tier: 'Tier 1 · Supreme',
    scopeSummary: 'Everything, including approvals by both Owners, VAT and private clients.',
  },
  {
    role: 'OFFICE_ADMIN',
    label: 'Office Admin',
    shortLabel: 'Office Admin',
    tier: 'Tier 2 · Admin',
    scopeSummary: 'Daily operations, Master Log proposals, reception attendance & standard accounting.',
  },
  {
    role: 'TEAM_MANAGER',
    label: 'Team Manager',
    shortLabel: 'Team Mgr',
    tier: 'Tier 3 · Mgmt',
    scopeSummary: 'Leads advisory desk, oversees team pipeline, online applications & partner referrals.',
  },
  {
    role: 'OPERATIONS_MANAGER',
    label: 'Operations Manager',
    shortLabel: 'Ops Mgr',
    tier: 'Tier 3 · Mgmt',
    scopeSummary: 'Controls bank logins, valuation orders, FOL tracking, NOC & DLD coordination.',
  },
  {
    role: 'HR_MANAGER',
    label: 'HR Manager',
    shortLabel: 'HR Mgr',
    tier: 'Tier 3 · Specialist',
    scopeSummary: 'Manages 360° HR dossiers, UAE visa and Emirates ID validity, attendance and salaries.',
  },
  {
    role: 'IT_MARKETING',
    label: 'IT & Marketing',
    shortLabel: 'IT / Mktg',
    tier: 'Tier 3 · Specialist',
    scopeSummary: 'Runs the website, featured rates, enquiries and campaigns.',
  },
  {
    role: 'ADVISOR',
    label: 'Mortgage Advisor',
    shortLabel: 'Advisor',
    tier: 'Tier 4 · Frontline',
    scopeSummary: 'Creator-scoped leads, cold calling, eligibility, 3-bank proposals & own case logins.',
  },
] as const;

export interface DepartmentDef {
  id: 'ownership' | 'administration' | 'sales' | 'operations' | 'hr' | 'marketing_it';
  label: string;
  /** Roles that belong to this department. Every role is in exactly one. */
  roles: readonly BwRole[];
  summary: string;
}

/** The company's departments. A person's department follows from their role, never from the free-text field on a staff file. */
export const DEPARTMENTS: readonly DepartmentDef[] = [
  { id: 'ownership', label: 'Management & Ownership', roles: ['OWNER'], summary: 'Everything, including owner approvals, access and audit.' },
  { id: 'administration', label: 'Office Administration', roles: ['OFFICE_ADMIN'], summary: 'Runs the office: every desk except the owner-only ones.' },
  { id: 'sales', label: 'Sales & Advisory', roles: ['TEAM_MANAGER', 'ADVISOR'], summary: 'Leads, calling, eligibility, proposals and cases. Advisors see their own work; the Team Manager sees the team.' },
  { id: 'operations', label: 'Operations', roles: ['OPERATIONS_MANAGER'], summary: 'Bank logins, valuations, final offers, NOC, transfer and disbursal.' },
  { id: 'hr', label: 'HR & People', roles: ['HR_MANAGER'], summary: 'Staff files, leave, attendance, payroll, certificates and slips.' },
  { id: 'marketing_it', label: 'Marketing & IT', roles: ['IT_MARKETING'], summary: 'Website, campaigns, social media and integrations.' },
];

export function departmentForRole(role: BwRole | null | undefined): DepartmentDef | null {
  return DEPARTMENTS.find((d) => role && d.roles.includes(role)) ?? null;
}

export const RBAC_MODULES: readonly RbacModuleDef[] = [
  {
    id: 'crm_cold_calling',
    title: '1. CRM & Cold Calling',
    shortLabel: 'CRM & Calls',
    description: 'Permanent BW-REF leads, cold calling lists, PDPL phone masking & routing rules.',
  },
  {
    id: 'mortgage_desk_rates',
    title: '2. Eligibility, Bank Offers & Rates',
    shortLabel: 'Eligibility & Bank Offers',
    description: 'CBUAE eligibility, 3-bank proposals, live EIBOR rate sheets & demo scenarios.',
  },
  {
    id: 'case_logins_vault',
    title: '3. Mortgage Applications & Vault',
    shortLabel: 'Mortgage Applications',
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
    description: 'Approvals by both Owners, private clients, staff files, salaries and access.',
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
  // 1. CRM & Cold Calling (7)
  {
    key: 'crm.leads_view_all',
    moduleId: 'crm_cold_calling',
    label: 'See all leads of the company',
    description: 'Every open lead of every staff member. Everyone else sees the leads they added or were given.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'crm.leads_create_edit',
    moduleId: 'crm_cold_calling',
    label: 'Add and change leads',
    description: 'Write in a new lead and work on your own. It gets its BW-REF number by itself.',
    defaultRoles: ALL,
  },
  {
    key: 'crm.cold_calling_desk',
    moduleId: 'crm_cold_calling',
    label: 'Cold calling and follow-ups',
    description: 'Call the numbers given to you, report on each call, set callbacks and turn a contact into a lead.',
    defaultRoles: ALL,
  },
  {
    key: 'crm.calling_lists_manage',
    moduleId: 'crm_cold_calling',
    label: 'Upload Bulk Sheets and assign work to all staff',
    description: 'Upload a file of numbers, and give numbers, leads and enquiries to anyone in any department, or keep them. Managers do the same for their own people.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'crm.enquiries_desk',
    moduleId: 'crm_cold_calling',
    label: 'Answer enquiries from the website, partners and clients',
    description: 'See and answer everything sent from the website, live chat, the Partner Hub and the client portal. Everyone else sees the enquiries given to them.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'crm.phone_unmask_direct',
    moduleId: 'crm_cold_calling',
    label: 'Show a hidden phone number (recorded)',
    description: 'Open the number of a private client. The reason is asked and saved.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'crm.routing_rules_manage',
    moduleId: 'crm_cold_calling',
    label: 'Choose who receives new leads',
    description: 'Share new leads in turn, by area or by loan size.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER'],
  },
  {
    key: 'crm.bulk_whatsapp_csv_import',
    moduleId: 'crm_cold_calling',
    label: 'Import leads from WhatsApp or a file',
    description: 'Paste WhatsApp messages or upload a file; the leads are read from it.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'IT_MARKETING'],
  },

  // 2. Eligibility, Bank Offers & Rates (6)
  {
    key: 'mortgage.eligibility_run',
    moduleId: 'mortgage_desk_rates',
    label: 'Check client eligibility',
    description: 'How much the client can borrow, and which of the 24 banks accept.',
    defaultRoles: ALL,
  },
  {
    key: 'mortgage.proposal_generate',
    moduleId: 'mortgage_desk_rates',
    label: 'Make a comparison of 3 banks',
    description: 'A client-ready page with 3 banks side by side.',
    defaultRoles: ALL,
  },
  {
    key: 'mortgage.policy_overrides',
    moduleId: 'mortgage_desk_rates',
    label: 'Change a bank rule for one case',
    description: 'Change the test rate, the debt limit or how a bonus is counted, for one case only.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'mortgage.live_rates_edit',
    moduleId: 'mortgage_desk_rates',
    label: 'Change EIBOR and bank rates',
    description: 'Update EIBOR and the rates of each bank.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'mortgage.calculators_access',
    moduleId: 'mortgage_desk_rates',
    label: 'Mortgage calculators',
    description: 'Monthly payment, Land Department costs, moving bank, cash from a home and more.',
    defaultRoles: ALL,
  },
  {
    key: 'mortgage.demo_scenarios_launch',
    moduleId: 'mortgage_desk_rates',
    label: 'Practice cases',
    description: 'Example clients to practise with: accepted, saved and rejected.',
    defaultRoles: ALL,
  },

  // 3. Mortgage Applications & Vault (6)
  {
    key: 'cases.login_create',
    moduleId: 'case_logins_vault',
    label: 'Mortgage applications and client portal',
    description: 'Open a case for a bank and send the client the link to upload papers.',
    defaultRoles: ALL,
  },
  {
    key: 'cases.login_view_all',
    moduleId: 'case_logins_vault',
    label: 'See all mortgage applications',
    description: 'Applications of every advisor, not only your own.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'cases.vault_verify_docs',
    moduleId: 'case_logins_vault',
    label: 'Approve or reject client documents',
    description: 'Check ID, salary, credit report and property papers before they go to the bank.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
  },
  {
    key: 'cases.bank_mail_dispatch',
    moduleId: 'case_logins_vault',
    label: 'Send applications and e-mails to banks',
    description: 'Save the bank’s reference and keep its e-mails with the case.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'cases.crm_vault_assign',
    moduleId: 'case_logins_vault',
    label: 'Assign private clients',
    description: 'Give a private client to an advisor.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER'],
  },
  {
    key: 'cases.client_portal_reset',
    moduleId: 'case_logins_vault',
    label: 'Reset a client’s portal password',
    description: 'Send a new link or password to a client.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },

  // 4. Pipeline & Disbursal (6)
  {
    key: 'pipeline.stage_advance',
    moduleId: 'pipeline_disbursal',
    label: 'Move a case to the next step',
    description: 'From approval to valuation, final offer, transfer and payout.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'],
  },
  {
    key: 'pipeline.valuation_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Book and record valuations',
    description: 'The valuation company, its fee and the value it gave.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'TEAM_MANAGER'],
  },
  {
    key: 'pipeline.fol_dld_manage',
    moduleId: 'pipeline_disbursal',
    label: 'Final offer, developer NOC and property transfer',
    description: 'Offer letters, NOC, trustee date and manager’s cheques.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'pipeline.disbursal_close',
    moduleId: 'pipeline_disbursal',
    label: 'Mark a loan as paid out and claim our commission',
    description: 'Record the amount paid out and start the invoice to the bank.',
    defaultRoles: ['OWNER', 'OPERATIONS_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'pipeline.partners_admin',
    moduleId: 'pipeline_disbursal',
    label: 'Approve or stop partners',
    description: 'Check a partner’s licence and open or close their portal.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },
  {
    key: 'pipeline.withdrawals_request',
    moduleId: 'pipeline_disbursal',
    label: 'Record cancelled cases and refunds',
    description: 'Why a case stopped, and what must be paid back.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'],
  },

  // 5. Finance & VAT (6)
  {
    key: 'finance.statements_view',
    moduleId: 'finance_vat',
    label: 'See profit, cash and accounts',
    description: 'What came in, what was spent, and who still owes.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.vat_invoice_issue',
    moduleId: 'finance_vat',
    label: 'Make tax invoices',
    description: 'Invoices to banks and clients with our tax number, also as an e-invoice.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.vat201_consolidated',
    moduleId: 'finance_vat',
    label: 'Prepare the VAT return',
    description: 'VAT to pay for the quarter, and VAT to claim back.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'finance.expenses_cashbook',
    moduleId: 'finance_vat',
    label: 'Expenses and petty cash',
    description: 'Office costs with their receipts.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.commissions_50_50',
    moduleId: 'finance_vat',
    label: 'Work out and pay advisor commissions',
    description: 'Each advisor’s share and partner payouts.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'finance.bank_reconciliation',
    moduleId: 'finance_vat',
    label: 'Match bank statements and close the year',
    description: 'Upload the bank statement and close a month or a year.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },

  // 6. Owner & HR Governance (6)
  {
    key: 'governance.owner_suite',
    moduleId: 'owner_hr_governance',
    label: 'Open the Owners’ pages',
    description: 'Owner Home, Company Overview and the money of the company.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'governance.quorum_2of2',
    moduleId: 'owner_hr_governance',
    label: 'Approve requests that need both Owners',
    description: 'Final deletion, partner payouts, the company seal and important changes.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'governance.hr_360_dossiers',
    moduleId: 'owner_hr_governance',
    label: 'Staff files and visas',
    description: 'Emirates ID, visa, passport and licence dates of each person.',
    defaultRoles: ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'],
  },
  {
    key: 'governance.wps_payroll_eosb',
    moduleId: 'owner_hr_governance',
    label: 'Monthly salaries (WPS) and end-of-service pay',
    description: 'See every salary, the salary file for the bank and the end-of-service amount.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'governance.salaries_pay',
    moduleId: 'owner_hr_governance',
    label: 'Approve and pay salaries',
    description: 'Check, approve and pay the monthly salaries. Only an Owner pays an Owner or HR.',
    defaultRoles: ['OWNER', 'HR_MANAGER'],
  },
  {
    key: 'governance.field_gps_monitor',
    moduleId: 'owner_hr_governance',
    label: 'Visits on the map and attendance',
    description: 'See field visits and office check-ins.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER'],
  },
  {
    key: 'governance.rbac_audit_manage',
    moduleId: 'owner_hr_governance',
    label: 'Change roles and access, and see the change history',
    description: 'Add staff accounts, change a role and see who did what.',
    ownerLocked: true,
    defaultRoles: ['OWNER'],
  },
  {
    key: 'governance.admin_console',
    moduleId: 'owner_hr_governance',
    label: 'Company settings, important changes and change history',
    description: 'Company details, changes waiting for approval, and who did what.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'governance.company_staff_vault',
    moduleId: 'owner_hr_governance',
    label: 'Company and staff documents',
    description: 'Upload and check company licences and staff papers, and renew them on time.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER', 'OPERATIONS_MANAGER'],
  },

  // 7. Tools, Comms, CMS & Backups (12)
  {
    key: 'tools.document_word_pdf_studio',
    moduleId: 'tools_backups',
    label: 'Write a letter, PDF tools and translator',
    description: 'Letters and memos, joining and reading PDFs, English to Arabic.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.document_studio_templates',
    moduleId: 'tools_backups',
    label: 'Letters and templates',
    description: 'Company letters, NOCs and letterheads.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'HR_MANAGER'],
  },
  {
    key: 'tools.website_cms_studio',
    moduleId: 'tools_backups',
    label: 'Change the website',
    description: 'Publish banners, featured rates, website enquiries, search text and the team page.',
    defaultRoles: ['OWNER', 'IT_MARKETING', 'OFFICE_ADMIN'],
  },
  {
    key: 'tools.meetings_pbx_inside',
    moduleId: 'tools_backups',
    label: 'Team meetings, calls and chat',
    description: 'Start video meetings, make calls and manage team channels.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.master_backup_export',
    moduleId: 'tools_backups',
    label: 'Download the full Excel backup',
    description: 'Download the full Excel backup.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN'],
  },
  {
    key: 'tools.social_media_hub',
    moduleId: 'tools_backups',
    label: 'Social media and staff videos',
    description: 'See the posts to share, mark them as posted, and send a video for approval.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.social_media_manage',
    moduleId: 'tools_backups',
    label: 'Create posts and approve staff videos',
    description: 'Prepare posts for the team and see who has posted.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'OPERATIONS_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'tools.ai_copilot',
    moduleId: 'tools_backups',
    label: 'AI assistant',
    description: 'Ask about UAE mortgage rules. Personal details are hidden first.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.academy_access',
    moduleId: 'tools_backups',
    label: 'Mortgage Academy',
    description: 'Lessons, videos, tests and certificates.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.ui_customise',
    moduleId: 'tools_backups',
    label: 'Change the layout',
    description: 'Open Change the Layout and the field, column and section editors. Only Owners and Office Admin publish for all staff.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER', 'IT_MARKETING'],
  },
  {
    key: 'tools.mobile_app_downloads',
    moduleId: 'tools_backups',
    label: 'Download the phone apps',
    description: 'Install Betterway OS and Betterway Inside on a phone.',
    defaultRoles: ALL,
  },
  {
    key: 'tools.integrations_manage',
    moduleId: 'tools_backups',
    label: 'Connect services',
    description: 'Connect the AI helper, Google sign-in, email, WhatsApp and phone lines.',
    defaultRoles: ['OWNER', 'OFFICE_ADMIN', 'IT_MARKETING'],
  },
] as const;

export const RBAC_PERMISSION_MAP: Readonly<Record<string, RbacPermissionDef>> = Object.fromEntries(
  RBAC_PERMISSIONS.map((p) => [p.key, p]),
);

export type RbacPermRequirement = string | readonly string[];

/** What a role may do. Fixed: there are no per-role or per-person exceptions. */
export function resolveEffectiveRbac(role: BwRole | null | undefined): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const p of RBAC_PERMISSIONS) {
    out[p.key] = role === 'OWNER' || Boolean(role && !p.ownerLocked && p.defaultRoles.includes(role));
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

  // Mortgage Workflow & Applications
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
  hr_documents: 'governance.wps_payroll_eosb',
  wps_batches: 'governance.wps_payroll_eosb',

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
  master_change_requests: 'governance.admin_console',

  // Letters & Templates
  doc_templates: 'tools.document_studio_templates',
  generated_docs: 'tools.document_studio_templates',
};

/**
 * Changing these needs more than opening them: attendance comes from a real check-in, and a public business card or
 * a qualification must not be written by the person it is about.
 */
export const ENTITY_WRITE_PERMISSIONS: Readonly<Record<string, RbacPermRequirement>> = {
  attendance_events: 'governance.hr_360_dossiers',
  field_sessions: 'governance.hr_360_dossiers',
  digital_cards: 'governance.hr_360_dossiers',
  competencies: 'governance.hr_360_dossiers',
  staff_qualifications: 'governance.hr_360_dossiers',
  activity_skill_rules: 'governance.hr_360_dossiers',
  agent_targets: 'crm.leads_view_all',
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
 * The permission each sidebar desk needs (ids from `SIDEBAR_CATALOG` in `sidebar-catalog.ts`),
 * kept equal to the desk's route guard in `ROUTE_PERMISSIONS` so a link never opens onto
 * "Access restricted". Desks left out (`sb-pin-home`, `sb-pin-my-team`)
 * are open to every signed-in staff member; an empty list means the same.
 */
export const NAV_ITEM_PERMISSIONS: Readonly<Record<string, RbacPermRequirement>> = {
  // My Day
  'sb-pin-owner': 'governance.owner_suite',
  'sb-pin-check-in': [],
  'sb-pin-my-work': [],
  'sb-pin-daily-work': [],
  'sb-pin-my-expenses': [],
  'sb-mw-advisor-desk': ['mortgage.eligibility_run', 'crm.cold_calling_desk'],

  // Leads & Cases
  'sb-mw-pipeline': ['pipeline.stage_advance', 'cases.login_view_all'],
  'sb-mw-case-groups': [],
  'sb-crm-cold-calling': 'crm.cold_calling_desk',
  'sb-crm-calling-lists': 'crm.calling_lists_manage',
  'sb-crm-ledger': ['crm.leads_create_edit', 'crm.leads_view_all'],
  // Without the enquiries permission the page lists only the ones given to this person.
  'sb-crm-enquiries': ['crm.enquiries_desk', 'crm.leads_create_edit'],
  'sb-crm-assign-work': ['crm.calling_lists_manage', 'crm.leads_view_all'],
  'sb-crm-team-leads': 'crm.leads_view_all',
  'sb-mw-consultations': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-mortgage-desk': ['mortgage.eligibility_run', 'mortgage.proposal_generate'],
  'sb-mw-mandate-kfs': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-crm-client-vault': ['cases.crm_vault_assign', 'cases.vault_verify_docs'],
  'sb-mw-statement-check': ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'],
  'sb-ts-bank-forms': 'tools.document_word_pdf_studio',
  'sb-mw-case-logins': ['cases.login_create', 'cases.login_view_all'],
  'sb-mw-valuations': ['pipeline.valuation_manage', 'pipeline.stage_advance'],
  'sb-mw-fol': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-noc': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-manager-cheques': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-mw-dld-transfer': ['pipeline.fol_dld_manage', 'pipeline.stage_advance'],
  'sb-ac-commissions': 'finance.commissions_50_50',
  'sb-mw-rate-reset': ['mortgage.eligibility_run', 'pipeline.stage_advance'],
  'sb-mw-refunds': 'pipeline.withdrawals_request',

  // Company Operations
  'sb-op-decisions': 'governance.quorum_2of2',
  'sb-op-owner-suite': 'governance.owner_suite',
  'sb-op-dashboard': ['cases.login_view_all', 'pipeline.stage_advance', 'finance.statements_view', 'governance.hr_360_dossiers', 'tools.website_cms_studio'],
  'sb-op-reports': ['finance.statements_view', 'pipeline.disbursal_close', 'cases.login_view_all'],
  'sb-op-calendar': ['pipeline.stage_advance', 'cases.login_create', 'tools.meetings_pbx_inside'],
  'sb-op-inside': 'tools.meetings_pbx_inside',
  'sb-op-meetings': 'tools.meetings_pbx_inside',
  'sb-op-work-automations': 'governance.admin_console',
  'sb-op-partner-agents': 'pipeline.partners_admin',
  'sb-op-website-studio': 'tools.website_cms_studio',
  'sb-op-social-media': 'tools.social_media_hub',
  'sb-op-agreements': ['finance.statements_view', 'governance.admin_console'],
  'sb-op-company-records': ['finance.statements_view', 'governance.admin_console'],
  'sb-op-delete-requests': ['governance.quorum_2of2', 'pipeline.fol_dld_manage'],

  // HR & Team
  'sb-op-team-hr': ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'],
  // Everyone files their own leave here; the approval and document tabs check HR access on the server.
  'sb-hr-desk': [],
  'sb-op-positions': 'governance.hr_360_dossiers',
  // Everyone sees their own month; leaders see their people (the server decides).
  'sb-hr-attendance-sheet': [],
  // A leader by position reaches the page from the notification; the server decides about whom.
  'sb-hr-check-ins': ['governance.hr_360_dossiers', 'governance.field_gps_monitor'],
  'sb-hr-pay-salaries': 'governance.wps_payroll_eosb',
  'sb-op-reception-qr': ['governance.hr_360_dossiers', 'governance.admin_console'],
  'sb-op-field-visits': ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'],
  // Everyone reads and accepts their own; only HR, Office Admin and Owners see all and write one.
  'sb-hr-warnings': [],
  'sb-op-company-vault': ['governance.company_staff_vault', 'governance.hr_360_dossiers', 'governance.admin_console'],
  'sb-op-onboarding-kits': [],
  'sb-op-digital-cards': [],
  'sb-ts-academy': 'tools.academy_access',

  // Accounts & Compliance
  'sb-ac-invoices': 'finance.vat_invoice_issue',
  'sb-ac-invoice-studio': 'finance.vat_invoice_issue',
  'sb-ac-receipts': 'finance.statements_view',
  'sb-ac-payments': 'finance.statements_view',
  'sb-ac-bills': 'finance.statements_view',
  'sb-ac-expenses': 'finance.expenses_cashbook',
  'sb-ac-bank-matching': 'finance.bank_reconciliation',
  'sb-ac-pnl-vat': 'finance.vat201_consolidated',
  'sb-ac-withdrawals': 'governance.quorum_2of2',
  'sb-ac-kyc-aml': ['finance.statements_view', 'governance.admin_console'],

  // Tools
  'sb-ac-doc-studio': 'tools.document_studio_templates',
  'sb-ts-word': 'tools.document_word_pdf_studio',
  'sb-ts-pdf-ocr': 'tools.document_word_pdf_studio',
  // The whole library: Operations and managers open a case's files on the case itself.
  'sb-ac-files-esign': ['finance.statements_view', 'governance.hr_360_dossiers'],
  'sb-ts-calculators': 'mortgage.calculators_access',
  'sb-ts-amortization': 'tools.document_word_pdf_studio',
  'sb-ts-ai': 'tools.ai_copilot',
  'sb-ts-lists': ['crm.leads_create_edit', 'tools.document_word_pdf_studio'],
  'sb-ts-mobile': 'tools.mobile_app_downloads',

  // Settings
  'sb-ts-company-settings': 'governance.admin_console',
  'sb-ts-staff-accounts': 'governance.admin_console',
  'sb-ts-roles': 'governance.admin_console',
  'sb-ts-integrations': 'tools.integrations_manage',
  'sb-ts-customise': 'tools.ui_customise',
  'sb-ts-backups': 'tools.master_backup_export',
  'sb-ts-audit': 'governance.admin_console',

  // Quick Create (top bar "New")
  'qc-lead': 'crm.leads_create_edit',
  'qc-deal': ['pipeline.stage_advance', 'cases.login_create'],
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
  { prefix: '/calling-lists', permission: 'crm.calling_lists_manage' },
  { prefix: '/enquiries', permission: ['crm.enquiries_desk', 'crm.leads_create_edit'] },
  { prefix: '/assign-work', permission: ['crm.calling_lists_manage', 'crm.leads_view_all'] },
  { prefix: '/crm-vault', permission: ['cases.crm_vault_assign', 'crm.phone_unmask_direct'] },
  { prefix: '/client-vault', permission: ['cases.crm_vault_assign', 'cases.vault_verify_docs'] },
  { prefix: '/crm-hub', permission: ['crm.leads_create_edit', 'crm.leads_view_all'] },
  { prefix: '/crm', permission: ['crm.leads_create_edit', 'crm.leads_view_all'] },
  { prefix: '/my-deals', permission: ['pipeline.stage_advance', 'cases.login_create'] },
  { prefix: '/whatsapp', permission: ['crm.leads_create_edit', 'crm.cold_calling_desk'] },
  { prefix: '/email', permission: ['crm.leads_create_edit', 'cases.bank_mail_dispatch'] },

  // Eligibility, Bank Offers & Calculators
  { prefix: '/advisor-desk', permission: ['mortgage.eligibility_run', 'crm.cold_calling_desk'] },
  { prefix: '/mortgage-desk', permission: ['mortgage.eligibility_run', 'mortgage.proposal_generate'] },
  { prefix: '/coordinator', permission: ['cases.login_create', 'cases.login_view_all'] },
  { prefix: '/pipeline', permission: ['pipeline.stage_advance', 'cases.login_view_all'] },
  { prefix: '/statement-check', permission: ['pipeline.stage_advance', 'cases.login_create', 'cases.login_view_all'] },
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
  { prefix: '/pay-salaries', permission: 'governance.wps_payroll_eosb' },
  { prefix: '/team', permission: ['governance.hr_360_dossiers', 'governance.wps_payroll_eosb'] },
  { prefix: '/field-live', permission: 'governance.field_gps_monitor' },
  { prefix: '/field-duty', permission: ['governance.field_gps_monitor', 'pipeline.stage_advance', 'crm.cold_calling_desk'] },
  { prefix: '/reception-qr', permission: ['governance.hr_360_dossiers', 'governance.admin_console'] },
  { prefix: '/calendar', permission: ['pipeline.stage_advance', 'cases.login_create', 'tools.meetings_pbx_inside'] },

  // Tools, CMS, Social, AI, Academy, Comms
  { prefix: '/studio', permission: 'tools.document_studio_templates' },
  { prefix: '/documents-tools', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/document-tools', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/amortization', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/bank-forms', permission: 'tools.document_word_pdf_studio' },
  { prefix: '/documents', permission: ['finance.statements_view', 'governance.hr_360_dossiers'] },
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
  { prefix: '/customise-ui', permission: 'tools.ui_customise' },
  { prefix: '/mobile-apps', permission: 'tools.mobile_app_downloads' },
  { prefix: '/integrations', permission: 'tools.integrations_manage' },
  { prefix: '/automations', permission: 'governance.admin_console' },
  { prefix: '/lists', permission: ['crm.leads_create_edit', 'tools.document_word_pdf_studio'] },
];

const ALWAYS_ALLOWED_PREFIXES = [
  '/',
  '/home',
  '/my-team',
  '/team-leads',
  '/case-groups',
  '/daily-work',
  '/check-in',
  '/check-ins',
  '/my-expenses',
  '/attendance-sheet',
  '/warnings',
  '/digital-cards',
  '/onboarding-kits',
  '/profile',
  '/my-work',
  '/demo-guide',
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

/** Record type behind an `/e/<entity>...` path, or null for any other page. */
export function entityKeyFromPath(pathname: string): string | null {
  return /^\/e\/([^/?#]+)/.exec(pathname)?.[1] ?? null;
}

/**
 * False when `pathname` is a record page the server would refuse to load.
 * `openEntities` lists the record types this person can open; leave it out when not known yet.
 */
export function canOpenEntityPath(pathname: string, openEntities?: ReadonlySet<string> | null): boolean {
  const key = entityKeyFromPath(pathname);
  return !key || !openEntities || openEntities.has(key);
}

/**
 * Evaluates whether a route pathname is permitted under the user's live effective RBAC permissions.
 * Uses longest-prefix matching across `ROUTE_PERMISSIONS` and entity-level matching on `/e/:entity`.
 */
export function canAccessRoutePath(
  pathname: string,
  effective: Record<string, boolean> | undefined | null,
  isOwner: boolean,
  openEntities?: ReadonlySet<string> | null,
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
    }
    return { allowed: canOpenEntityPath(clean, openEntities) };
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

export function resolvePermittedSidebarFolders(
  effective: Record<string, boolean>,
  isOwner: boolean,
  openEntities?: ReadonlySet<string> | null,
): PermittedFolderSummary[] {
  return SIDEBAR_CATALOG.map((folder) => {
    const desks = folder.items
      .filter((item) => {
        if (item.ownerOnly) return isOwner;
        if (item.nonOwnerOnly) return !isOwner;
        if (isOwner) return true;
        const reqPerm = NAV_ITEM_PERMISSIONS[item.id];
        return canAccessPermission(effective, reqPerm, false) && canOpenEntityPath(item.path, openEntities);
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
