import type { UserRole } from '@/lib/domain/types';

export type HrDocumentStatus = 'Verified' | 'Uploaded' | 'Pending' | 'Not Applicable';

export type EmploymentStatus =
  | 'Active'
  | 'Probation'
  | 'On Leave'
  | 'Notice Period'
  | 'Resigned'
  | 'Terminated';

export type EmploymentType =
  | 'Full-Time (MOHRE)'
  | 'Partner / Owner'
  | 'Commission + Retainer'
  | 'Part-Time'
  | 'Consultant';

export interface StaffHrDocumentItem {
  id: string;
  key: string;
  category: 'Contract & Legal' | 'Identity & Visa' | 'Banking & Insurance' | 'Compliance & Onboarding';
  name: string;
  mandatory: boolean;
  status: HrDocumentStatus;
  fileName?: string;
  refNumber?: string;
  expiryDate?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  notes?: string;
}

export interface StaffCompanyAsset {
  id: string;
  item: string;
  category: 'Laptop / IT' | 'Mobile / SIM' | 'Access Card' | 'Parking / Vehicle' | 'Other';
  serialOrTag: string;
  issuedDate: string;
  condition: 'Good' | 'New' | 'Needs Service' | 'Returned';
  notes?: string;
}

export interface StaffAppraisalEntry {
  id: string;
  date: string;
  period: string;
  reviewer: string;
  rating: 'Exceeds Expectations' | 'Meets Expectations' | 'Developing' | 'Needs Improvement';
  summary: string;
  incrementAed?: number;
}

export interface StaffHrLogEntry {
  id: string;
  date: string;
  kind: 'Appreciation' | 'Coaching' | 'Warning' | 'Promotion' | 'General';
  issuedBy: string;
  note: string;
}

export interface StaffHrMasterRecord {
  id: string;
  empCode: string;
  slug: string;
  /** 1. Identity & Contact */
  fullName: string;
  nameAr: string;
  email: string;
  personalEmail: string;
  phone: string;
  whatsapp: string;
  sipExtension: string;
  dateOfBirth: string;
  gender: 'Male' | 'Female' | 'Prefer not to say';
  maritalStatus: 'Single' | 'Married' | 'Other';
  nationality: string;
  bloodGroup: string;
  uaeAddress: string;
  homeCountryAddress: string;
  avatarUrl: string | null;
  portraitUrl: string | null;
  initials: string;
  specialties: string[];

  /** 2. Employment & Contract */
  role: UserRole;
  tier: 'Owner' | 'Management' | 'Specialist' | 'Administration';
  designation: string;
  department: string;
  reportingManager: string;
  workBranch: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  joinDate: string;
  probationEndDate: string;
  confirmationDate: string;
  contractType: 'MOHRE Limited 2-Year' | 'Partner / Investor MOA' | 'Fixed-Term Consultancy';
  contractStartDate: string;
  contractExpiryDate: string;
  noticePeriodDays: number;
  workShift: string;
  weeklyOff: string;
  fieldVisitEligible: boolean;
  monthlyTargetAed: number;
  commissionSplitPct: number;

  /** 3. UAE Immigration, Visa, Emirates ID & Statutory */
  passportNo: string;
  passportCountry: string;
  passportIssueDate: string;
  passportExpiryDate: string;
  emiratesIdNo: string;
  emiratesIdIssueDate: string;
  emiratesIdExpiryDate: string;
  visaUidNo: string;
  visaNumber: string;
  visaSponsor: string;
  visaIssueDate: string;
  visaExpiryDate: string;
  mohreLabourCardNo: string;
  mohreContractNo: string;
  labourCardExpiryDate: string;
  medicalInsuranceProvider: string;
  medicalPolicyNo: string;
  medicalTier: string;
  medicalExpiryDate: string;
  iloeCertNo: string;
  iloeExpiryDate: string;
  reraBrokerCardNo: string;
  reraCardExpiryDate: string;

  /** 4. Compensation, Allowances, WPS Bank & Gratuity (Restricted to Owners, HR & Self) */
  basicSalaryAed?: number;
  housingAllowanceAed?: number;
  transportAllowanceAed?: number;
  phoneAllowanceAed?: number;
  otherAllowanceAed?: number;
  fixedDeductionsAed?: number;
  grossSalaryAed?: number;
  netSalaryAed?: number;
  annualAirfareAed?: number;
  airfareCycle?: 'Annual' | 'Bi-Annual' | 'Not Applicable';
  leaveSalaryEligible?: boolean;
  bankName?: string;
  accountHolderName?: string;
  iban?: string;
  wpsRoutingCode?: string;
  paymentMode?: 'MOHRE WPS' | 'Owner Draw / Corporate Transfer' | 'Direct Bank Transfer';
  eosbGratuityAed?: number;
  compensationRedacted?: boolean;

  /** 5. Leave Balances & Attendance */
  annualLeaveQuotaDays: number;
  annualLeaveTakenDays: number;
  /** Calendar year (Dubai) the leave-taken counters belong to; they restart at 0 each January. */
  leaveYear?: number;
  annualLeaveRemainingDays: number;
  sickLeaveTakenDays: number;
  emergencyLeaveTakenDays: number;
  unpaidLeaveTakenDays: number;
  lastLeaveSummary: string;

  /** 6. Complete HR Legal & Onboarding Document Checklist */
  hrDocuments: StaffHrDocumentItem[];

  /** 7. Emergency Contact, Assets, Appraisals & HR Notes */
  emergencyContact: {
    name: string;
    relationship: string;
    phone: string;
    alternatePhone: string;
    homeCountryContact: string;
  };
  assetsIssued: StaffCompanyAsset[];
  appraisals: StaffAppraisalEntry[];
  hrNotesLog: StaffHrLogEntry[];

  /** 8. Individual Permission Overrides synced with Dedicated Role & Access Checklist */
  permissionOverrides: Partial<Record<PermissionKey, boolean>>;

  updatedAt: string;
  updatedBy: string;
}

export type ExpirySeverity = 'EXPIRED' | 'EXPIRING_30D' | 'EXPIRING_60D' | 'VALID' | 'MISSING';

export interface StaffComplianceExpiryAlert {
  field: string;
  label: string;
  expiryDate: string;
  daysRemaining: number | null;
  severity: ExpirySeverity;
}

// ======================================================================================
// DEDICATED ROLE & ACCESS PERMISSION CHECKLIST CATALOG (36 PERMISSIONS · 8 MODULES)
// ======================================================================================

export type PermissionModuleId =
  | 'leads_crm'
  | 'pipeline_bank_mail'
  | 'portal_vault'
  | 'owner_executive'
  | 'finance_expenses'
  | 'hr_staff'
  | 'compliance_masters'
  | 'platform_ui';

export type PermissionKey =
  // 1. Leads, Cold Calling & CRM
  | 'leads.view_all'
  | 'leads.view_own_team'
  | 'leads.create_edit'
  | 'leads.cancel_lost'
  | 'leads.unmask_phone_direct'
  // 2. Corporate Mortgage Pipeline & Bank Mail
  | 'pipeline.open_case_login'
  | 'pipeline.edit_info_sheet'
  | 'pipeline.ops_review_gate'
  | 'pipeline.apply_bank_login_mail'
  | 'pipeline.reply_log_bank_reverts'
  | 'pipeline.advance_stages'
  | 'pipeline.approve_deletions'
  // 3. Client Portal & Document Vault
  | 'portal.provision_credentials'
  | 'portal.verify_client_docs'
  | 'vault.access_company_all'
  | 'vault.document_studio'
  // 4. Executive & Owner Command
  | 'owner.executive_workspace'
  | 'owner.private_fast_track'
  | 'owner.consolidated_vat'
  | 'owner.approve_governance_queues'
  | 'owner.bank_mail_briefings'
  // 5. Finance, Commissions & Expenses
  | 'finance.standard_accounts'
  | 'finance.approve_expenses'
  | 'finance.company_sheet_petty_cash'
  | 'finance.edit_commissions'
  | 'finance.export_master_excel'
  // 6. HR, Staff Records & Payroll
  | 'hr.view_directory'
  | 'hr.manage_staff_dossiers'
  | 'hr.view_salaries_gratuity'
  | 'hr.export_wps_payroll'
  | 'hr.approve_leaves'
  | 'hr.manage_role_access'
  // 7. Compliance, Masters & Security
  | 'masters.write_direct'
  | 'masters.propose_changes'
  | 'compliance.cbuae_aml_rera'
  | 'security.audit_logs'
  // 8. Platform, Website & UI Controls
  | 'platform.website_social_studio'
  | 'platform.customise_ui'
  | 'platform.view_all_field_gps'
  | 'platform.sip_phone_inside';

export interface PermissionDefinition {
  key: PermissionKey;
  moduleId: PermissionModuleId;
  label: string;
  description: string;
  sensitivity: 'STANDARD' | 'ELEVATED' | 'OWNER_CRITICAL';
}

export interface PermissionModuleDefinition {
  id: PermissionModuleId;
  order: number;
  title: string;
  subtitle: string;
}

export const PERMISSION_MODULES: readonly PermissionModuleDefinition[] = [
  {
    id: 'leads_crm',
    order: 1,
    title: '1. Leads, Cold Calling & CRM',
    subtitle: 'Lead intake, permanent BW-REF tracking, status control & PDPL phone masking',
  },
  {
    id: 'pipeline_bank_mail',
    order: 2,
    title: '2. Corporate Pipeline & In-Platform Bank Mail',
    subtitle: 'Case Login creation, Information Sheet, Operations review gate & partner bank email threads',
  },
  {
    id: 'portal_vault',
    order: 3,
    title: '3. Client Portal & Document Vault',
    subtitle: 'Single-application portal credentials, document verification & letterhead studio',
  },
  {
    id: 'owner_executive',
    order: 4,
    title: '4. Executive & Owner Command',
    subtitle: 'Owner private lanes, consolidated VAT, dual-owner approvals & live Bank Mail intelligence',
  },
  {
    id: 'finance_expenses',
    order: 5,
    title: '5. Finance, Commissions & Expenses',
    subtitle: 'Tax invoices, expense approvals, petty cash cashbook, advisor splits & Excel backups',
  },
  {
    id: 'hr_staff',
    order: 6,
    title: '6. HR, Staff Master Dossiers & Payroll',
    subtitle: 'Staff records, visas/EIDs, salary/EOSB gratuity, MOHRE WPS payroll & access checklist',
  },
  {
    id: 'compliance_masters',
    order: 7,
    title: '7. Compliance, Company Masters & Security',
    subtitle: '24-bank master logs, CBUAE/RERA/AML compliance & immutable security audit trails',
  },
  {
    id: 'platform_ui',
    order: 8,
    title: '8. Platform, Website, Field GPS & UI',
    subtitle: 'Public website CMS, UI customiser, live field GPS & internal SIP/Inside channels',
  },
] as const;

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // 1. Leads, Cold Calling & CRM
  {
    key: 'leads.view_all',
    moduleId: 'leads_crm',
    label: 'View All Company Leads & Statuses',
    description: 'See every lead across all advisors including Ongoing (Green) and Cancelled/Lost (Red) monitors',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'leads.view_own_team',
    moduleId: 'leads_crm',
    label: 'View Own / Assigned Leads & Cold Calling Sheet',
    description: 'Access Cold Calling desk, follow-ups, and assigned CRM enquiries',
    sensitivity: 'STANDARD',
  },
  {
    key: 'leads.create_edit',
    moduleId: 'leads_crm',
    label: 'Create & Update Leads (Permanent BW-REF #)',
    description: 'Log new inbound/cold-call leads and update enquiry notes',
    sensitivity: 'STANDARD',
  },
  {
    key: 'leads.cancel_lost',
    moduleId: 'leads_crm',
    label: 'Mark Leads Cancelled / Lost with Red Alert Reason',
    description: 'Close out cancelled or lost leads with mandatory reason notification',
    sensitivity: 'STANDARD',
  },
  {
    key: 'leads.unmask_phone_direct',
    moduleId: 'leads_crm',
    label: 'Direct Unmasked Client Phone Visibility (PDPL)',
    description: 'View unmasked borrower phone numbers directly without reveal-audit gate',
    sensitivity: 'OWNER_CRITICAL',
  },

  // 2. Corporate Mortgage Pipeline & Bank Mail
  {
    key: 'pipeline.open_case_login',
    moduleId: 'pipeline_bank_mail',
    label: 'Open Case Login & Alert Operations Manager (Elton)',
    description: 'Create Case Logins carrying permanent BW-REF # and send Case ID + docs alerts to Operations',
    sensitivity: 'STANDARD',
  },
  {
    key: 'pipeline.edit_info_sheet',
    moduleId: 'pipeline_bank_mail',
    label: 'Prepare, Edit & Print Corporate Information Sheet',
    description: 'Maintain CBUAE DBR/LTV Information Sheet and export printable PDF',
    sensitivity: 'STANDARD',
  },
  {
    key: 'pipeline.ops_review_gate',
    moduleId: 'pipeline_bank_mail',
    label: 'Operations Review Gate (Approve / Query Missing Docs)',
    description: 'Review Case Logins & Information Sheets, query missing docs back to Team Manager, or clear for Bank Login',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'pipeline.apply_bank_login_mail',
    moduleId: 'pipeline_bank_mail',
    label: 'Apply for Bank Login via Platform Email (Same Ref #)',
    description: 'Dispatch official Bank Login application emails to partner banks attaching Information Sheet & docs',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'pipeline.reply_log_bank_reverts',
    moduleId: 'pipeline_bank_mail',
    label: 'Reply to Bank & Log Inbound Bank Revert Emails',
    description: 'Manage two-way bank email conversations inside the platform and trigger automated Owner analysis',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'pipeline.advance_stages',
    moduleId: 'pipeline_bank_mail',
    label: 'Advance 12-Step Mortgage Pipeline Stages',
    description: 'Move cases from Pre-Approval through Valuation, FOL, Developer NOC, Disbursal & Commission',
    sensitivity: 'STANDARD',
  },
  {
    key: 'pipeline.approve_deletions',
    moduleId: 'pipeline_bank_mail',
    label: 'Approve Permanent Record Deletions',
    description: 'Authorize final deletion of soft-deleted cases, leads, or documents',
    sensitivity: 'OWNER_CRITICAL',
  },

  // 3. Client Portal & Document Vault
  {
    key: 'portal.provision_credentials',
    moduleId: 'portal_vault',
    label: 'Provision & Share Isolated Client Portal Credentials',
    description: 'Generate single-application Ref ID + temporary password invites for borrowers',
    sensitivity: 'STANDARD',
  },
  {
    key: 'portal.verify_client_docs',
    moduleId: 'portal_vault',
    label: 'Verify Client & Co-Borrower Uploaded Documents',
    description: 'Mark KYC, income, bank statements, and property files as Verified or Rejected',
    sensitivity: 'STANDARD',
  },
  {
    key: 'vault.access_company_all',
    moduleId: 'portal_vault',
    label: 'Access Full Company Client Document Vault',
    description: 'Inspect document vaults across all creators (Advisors remain strictly creator-isolated when unchecked)',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'vault.document_studio',
    moduleId: 'portal_vault',
    label: 'Use Document Studio (40+ Letterhead Templates)',
    description: 'Generate official mortgage, bank, HR & compliance letters on Betterway Dubai letterhead',
    sensitivity: 'STANDARD',
  },

  // 4. Executive & Owner Command
  {
    key: 'owner.executive_workspace',
    moduleId: 'owner_executive',
    label: "Access Owner Suite (Warda's Place / Shabib's Corner)",
    description: 'Open dedicated Owner executive workspace and company-wide command views',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'owner.private_fast_track',
    moduleId: 'owner_executive',
    label: 'Access Private Fast-Track VIP Deals',
    description: 'Create and view strictly private Owner-only client files and invoices',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'owner.consolidated_vat',
    moduleId: 'owner_executive',
    label: 'Access Combined Accounts & Consolidated UAE VAT 201',
    description: 'View full P&L and UAE FTA VAT returns including private executive lanes',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'owner.approve_governance_queues',
    moduleId: 'owner_executive',
    label: 'Approve Dual-Owner & Master Governance Queues',
    description: 'Sign off on Master Log proposals, refund approvals, and high-value disbursements',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'owner.bank_mail_briefings',
    moduleId: 'owner_executive',
    label: 'Receive Automated Owner Bank Mail Intelligence Briefings',
    description: 'Auto-briefed in Notification Bell & Dashboard on every analyzed bank revert and risk flag',
    sensitivity: 'ELEVATED',
  },

  // 5. Finance, Commissions & Expenses
  {
    key: 'finance.standard_accounts',
    moduleId: 'finance_expenses',
    label: 'View Standard Accounts, Tax Invoices & Receipts',
    description: 'Manage bank DSA tax invoices, receipts, supplier bills, and bank matching',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'finance.approve_expenses',
    moduleId: 'finance_expenses',
    label: 'Approve & Settle All-Staff Expense Claims',
    description: 'Review, approve, reject, and mark paid employee reimbursement claims',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'finance.company_sheet_petty_cash',
    moduleId: 'finance_expenses',
    label: 'Manage Company Expense Sheet & Petty Cash Cashbook',
    description: 'Post operating costs, 5% UAE input VAT entries, and petty cash float vouchers',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'finance.edit_commissions',
    moduleId: 'finance_expenses',
    label: 'Manage Advisor & 3rd-Party Commission Splits',
    description: 'Configure DSA payout splits and release advisor / broker referral settlements',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'finance.export_master_excel',
    moduleId: 'finance_expenses',
    label: 'Export Master Backup & Accounting Excel Workbooks',
    description: 'Download full company Excel backups and financial ledgers',
    sensitivity: 'ELEVATED',
  },

  // 6. HR, Staff Records & Payroll
  {
    key: 'hr.view_directory',
    moduleId: 'hr_staff',
    label: 'View Team Directory, Extensions & Attendance Feed',
    description: 'Browse staff directory, SIP extensions, and daily Oud Metha QR attendance',
    sensitivity: 'STANDARD',
  },
  {
    key: 'hr.manage_staff_dossiers',
    moduleId: 'hr_staff',
    label: 'Create & Edit Complete Staff HR Dossiers & Legal Docs',
    description: 'Record staff identity, contracts, visas, EIDs, assets, appraisals, and 14-item HR document checklist',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'hr.view_salaries_gratuity',
    moduleId: 'hr_staff',
    label: 'View & Edit Staff Salaries, Allowances, IBAN & EOSB Gratuity',
    description: 'Access confidential compensation packages, WPS bank accounts, and UAE gratuity accrual',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'hr.export_wps_payroll',
    moduleId: 'hr_staff',
    label: 'Generate & Export UAE MOHRE WPS .SIF Payroll',
    description: 'Generate Central Bank EDR/SCR payroll files for monthly salary transfer',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'hr.approve_leaves',
    moduleId: 'hr_staff',
    label: 'Approve / Reject Staff Leave Requests',
    description: 'Decide annual, medical, emergency, and unpaid MOHRE leave applications',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'hr.manage_role_access',
    moduleId: 'hr_staff',
    label: 'Manage Dedicated Role & Staff Access Checklist',
    description: 'Edit role permission checklists and grant/revoke per-staff access overrides',
    sensitivity: 'OWNER_CRITICAL',
  },

  // 7. Compliance, Masters & Security
  {
    key: 'masters.write_direct',
    moduleId: 'compliance_masters',
    label: 'Direct Write to Company Master Registries',
    description: 'Edit partner banks, APL projects, developers, communities & branches without approval queue',
    sensitivity: 'OWNER_CRITICAL',
  },
  {
    key: 'masters.propose_changes',
    moduleId: 'compliance_masters',
    label: 'Propose Changes to Company Master Logs',
    description: 'Submit additions/edits to Master Logs for Owner sign-off',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'compliance.cbuae_aml_rera',
    moduleId: 'compliance_masters',
    label: 'Manage CBUAE, RERA, AML & goAML Compliance Desk',
    description: 'Run KYC/PEP screening, trade licence renewals, and regulatory registers',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'security.audit_logs',
    moduleId: 'compliance_masters',
    label: 'Edit Security Masters & Inspect Full Audit Trails',
    description: 'Configure reception QR/geofence security rules and review immutable audit logs',
    sensitivity: 'OWNER_CRITICAL',
  },

  // 8. Platform, Website & UI Controls
  {
    key: 'platform.website_social_studio',
    moduleId: 'platform_ui',
    label: 'Manage Public Website Rates, Offers & Social Studio',
    description: 'Publish mortgage rates, banners, and campaigns on betterwaymortgages.ae',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'platform.customise_ui',
    moduleId: 'platform_ui',
    label: 'Customise Company OS UI, Themes & Section Layout',
    description: 'Modify UI themes, card effects, hidden nav sections, and custom fields',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'platform.view_all_field_gps',
    moduleId: 'platform_ui',
    label: 'View All Staff Live Field GPS Visits & Screen Time',
    description: 'Monitor team bank/valuation/trustee field visits and daily active workspace analytics',
    sensitivity: 'ELEVATED',
  },
  {
    key: 'platform.sip_phone_inside',
    moduleId: 'platform_ui',
    label: 'Use Betterway Phone (SIP), Video Meetings & Inside Chat',
    description: 'Access internal softphone extensions, team meetings, and Betterway Inside channels',
    sensitivity: 'STANDARD',
  },
] as const;

export const ALL_ROLES: readonly UserRole[] = [
  'OWNER',
  'TEAM_MANAGER',
  'OPERATIONS_MANAGER',
  'HR_MANAGER',
  'IT_MARKETING',
  'ADVISOR',
  'OFFICE_ADMIN',
] as const;

export const ROLE_META: Record<UserRole, { label: string; badge: string; scopeSummary: string }> = {
  OWNER: {
    label: 'Owner / Managing Executive',
    badge: '100% Authority',
    scopeSummary: 'Full company command, private lanes, dual-owner approvals, live Bank Mail intelligence & HR/Payroll.',
  },
  TEAM_MANAGER: {
    label: 'Team Manager',
    badge: 'Sales & Case Login',
    scopeSummary: 'Handles customers, all team leads (BW-REF #), opens Case Logins & alerts Operations Manager (Elton).',
  },
  OPERATIONS_MANAGER: {
    label: 'Operations Manager',
    badge: 'Review & Bank Mail',
    scopeSummary: 'Reviews Case Logins + Information Sheet, emails Bank Logins (same Ref #) & handles Bank Reverts.',
  },
  HR_MANAGER: {
    label: 'HR Manager',
    badge: 'People & MOHRE WPS',
    scopeSummary: 'Complete Staff HR Dossiers, UAE Visas/EIDs, Leave approvals, Salaries, EOSB Gratuity & WPS .SIF.',
  },
  IT_MARKETING: {
    label: 'IT & Marketing',
    badge: 'Website & Growth',
    scopeSummary: 'Public website studio, rates/offers CMS, digital growth campaigns, internal phone & comms.',
  },
  ADVISOR: {
    label: 'Mortgage Advisor',
    badge: 'Creator-Isolated',
    scopeSummary: 'Strictly isolated to own created leads & Case Logins; CBUAE calculators, proposals & Client Portal invites.',
  },
  OFFICE_ADMIN: {
    label: 'Office Admin / Coordinator',
    badge: 'Coordinator & Admin',
    scopeSummary: 'Operations coordination, Bank Mail support, standard accounts, petty cash, HR records & UI customisation.',
  },
};

export function getRoleMeta(role?: string | null): { label: string; badge: string; scopeSummary: string } {
  if (role && role in ROLE_META) {
    return ROLE_META[role as UserRole];
  }
  const fallback = String(role || 'Staff').replace(/_/g, ' ');
  return {
    label: fallback,
    badge: 'Staff',
    scopeSummary: 'Assigned corporate workspace role.',
  };
}

export function makeDefaultRolePermissions(): Record<UserRole, Record<PermissionKey, boolean>> {
  const build = (granted: PermissionKey[]): Record<PermissionKey, boolean> => {
    const set = new Set<PermissionKey>(granted);
    const out = {} as Record<PermissionKey, boolean>;
    for (const p of PERMISSION_CATALOG) {
      out[p.key] = set.has(p.key);
    }
    return out;
  };

  return {
    OWNER: build(PERMISSION_CATALOG.map((p) => p.key)),
    TEAM_MANAGER: build([
      'leads.view_all',
      'leads.view_own_team',
      'leads.create_edit',
      'leads.cancel_lost',
      'pipeline.open_case_login',
      'pipeline.edit_info_sheet',
      'pipeline.advance_stages',
      'portal.provision_credentials',
      'portal.verify_client_docs',
      'vault.document_studio',
      'hr.view_directory',
      'platform.view_all_field_gps',
      'platform.sip_phone_inside',
    ]),
    OPERATIONS_MANAGER: build([
      'leads.view_all',
      'leads.view_own_team',
      'leads.create_edit',
      'pipeline.open_case_login',
      'pipeline.edit_info_sheet',
      'pipeline.ops_review_gate',
      'pipeline.apply_bank_login_mail',
      'pipeline.reply_log_bank_reverts',
      'pipeline.advance_stages',
      'portal.provision_credentials',
      'portal.verify_client_docs',
      'vault.access_company_all',
      'vault.document_studio',
      'finance.export_master_excel',
      'hr.view_directory',
      'platform.view_all_field_gps',
      'platform.sip_phone_inside',
    ]),
    HR_MANAGER: build([
      'vault.document_studio',
      'hr.view_directory',
      'hr.manage_staff_dossiers',
      'hr.view_salaries_gratuity',
      'hr.export_wps_payroll',
      'hr.approve_leaves',
      'platform.sip_phone_inside',
    ]),
    IT_MARKETING: build([
      'vault.document_studio',
      'hr.view_directory',
      'platform.website_social_studio',
      'platform.sip_phone_inside',
    ]),
    ADVISOR: build([
      'leads.view_own_team',
      'leads.create_edit',
      'leads.cancel_lost',
      'pipeline.open_case_login',
      'pipeline.edit_info_sheet',
      'pipeline.advance_stages',
      'portal.provision_credentials',
      'portal.verify_client_docs',
      'vault.document_studio',
      'hr.view_directory',
      'platform.sip_phone_inside',
    ]),
    OFFICE_ADMIN: build([
      'leads.view_all',
      'leads.view_own_team',
      'leads.create_edit',
      'pipeline.open_case_login',
      'pipeline.edit_info_sheet',
      'pipeline.ops_review_gate',
      'pipeline.apply_bank_login_mail',
      'pipeline.reply_log_bank_reverts',
      'pipeline.advance_stages',
      'portal.provision_credentials',
      'portal.verify_client_docs',
      'vault.access_company_all',
      'vault.document_studio',
      'finance.standard_accounts',
      'finance.company_sheet_petty_cash',
      'finance.export_master_excel',
      'hr.view_directory',
      'hr.manage_staff_dossiers',
      'hr.manage_role_access',
      'masters.propose_changes',
      'compliance.cbuae_aml_rera',
      'platform.customise_ui',
      'platform.view_all_field_gps',
      'platform.sip_phone_inside',
    ]),
  };
}

export interface AccessAuditEntry {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  targetType: 'ROLE' | 'STAFF';
  targetId: string;
  targetLabel: string;
  summary: string;
}

export interface RoleAccessStoreState {
  rolePermissions: Record<UserRole, Record<PermissionKey, boolean>>;
  auditLog: AccessAuditEntry[];
  updatedAt: string;
  updatedBy: string;
}

export const STANDARD_HR_DOC_TEMPLATE: ReadonlyArray<{
  key: string;
  category: StaffHrDocumentItem['category'];
  name: string;
  mandatory: boolean;
}> = [
  { key: 'offer_letter', category: 'Contract & Legal', name: 'Signed Employment Offer Letter', mandatory: true },
  { key: 'mohre_contract', category: 'Contract & Legal', name: 'Signed MOHRE Labour Contract', mandatory: true },
  { key: 'nda_confidentiality', category: 'Contract & Legal', name: 'Signed NDA & Confidentiality Agreement', mandatory: true },
  { key: 'code_of_conduct', category: 'Contract & Legal', name: 'Signed Company Policy & Code of Conduct Undertaking', mandatory: true },
  { key: 'pdpl_non_compete', category: 'Contract & Legal', name: 'Signed PDPL Client Data & Non-Compete Undertaking', mandatory: true },
  { key: 'commission_policy', category: 'Contract & Legal', name: 'Signed Commission Structure & Clawback Agreement', mandatory: false },
  { key: 'prev_noc_cancel', category: 'Identity & Visa', name: 'Previous Employer NOC / Visa Cancellation Paper', mandatory: true },
  { key: 'passport_visa_copy', category: 'Identity & Visa', name: 'Passport Color Copy & UAE Residence Visa Page', mandatory: true },
  { key: 'emirates_id_copy', category: 'Identity & Visa', name: 'Emirates ID Copy (Front & Back)', mandatory: true },
  { key: 'degree_attested', category: 'Compliance & Onboarding', name: 'Attested Educational Degree / Professional Certificates', mandatory: true },
  { key: 'medical_insurance', category: 'Banking & Insurance', name: 'UAE Medical Fitness Certificate & Health Insurance Card', mandatory: true },
  { key: 'iloe_certificate', category: 'Banking & Insurance', name: 'ILOE UAE Unemployment Insurance Certificate', mandatory: true },
  { key: 'wps_iban_letter', category: 'Banking & Insurance', name: 'UAE Bank Account IBAN Letter (MOHRE WPS)', mandatory: true },
  { key: 'photo_qr_access', category: 'Compliance & Onboarding', name: 'Passport Photo, SIP Extension & Reception QR Enrollment', mandatory: true },
] as const;

export function evaluateStaffComplianceAlerts(rec: StaffHrMasterRecord): StaffComplianceExpiryAlert[] {
  const checks: Array<{ field: string; label: string; dateStr: string }> = [
    { field: 'passportExpiryDate', label: 'Passport', dateStr: rec.passportExpiryDate },
    { field: 'emiratesIdExpiryDate', label: 'Emirates ID', dateStr: rec.emiratesIdExpiryDate },
    { field: 'visaExpiryDate', label: 'UAE Residence Visa', dateStr: rec.visaExpiryDate },
    { field: 'labourCardExpiryDate', label: 'MOHRE Labour Card', dateStr: rec.labourCardExpiryDate },
    { field: 'medicalExpiryDate', label: 'Medical Insurance', dateStr: rec.medicalExpiryDate },
    { field: 'iloeExpiryDate', label: 'ILOE Insurance', dateStr: rec.iloeExpiryDate },
    { field: 'contractExpiryDate', label: 'Employment Contract', dateStr: rec.contractExpiryDate },
  ];

  if (rec.reraBrokerCardNo || rec.reraCardExpiryDate) {
    checks.push({ field: 'reraCardExpiryDate', label: 'RERA / Broker Card', dateStr: rec.reraCardExpiryDate });
  }

  const now = Date.now();
  return checks.map((c) => {
    const clean = String(c.dateStr || '').trim();
    if (!clean || clean === 'Permanent' || clean === 'N/A') {
      return {
        field: c.field,
        label: c.label,
        expiryDate: clean || 'Not Set',
        daysRemaining: null,
        severity: clean === 'Permanent' || clean === 'N/A' ? 'VALID' : 'MISSING',
      };
    }
    const ms = Date.parse(clean);
    if (!Number.isFinite(ms)) {
      return { field: c.field, label: c.label, expiryDate: clean, daysRemaining: null, severity: 'MISSING' };
    }
    const daysRemaining = Math.ceil((ms - now) / 86_400_000);
    const severity: ExpirySeverity =
      daysRemaining < 0
        ? 'EXPIRED'
        : daysRemaining <= 30
          ? 'EXPIRING_30D'
          : daysRemaining <= 60
            ? 'EXPIRING_60D'
            : 'VALID';
    return { field: c.field, label: c.label, expiryDate: clean, daysRemaining, severity };
  });
}

export function resolveEffectivePermissions(
  role: UserRole,
  rolePermissions: Record<UserRole, Record<PermissionKey, boolean>>,
  overrides?: Partial<Record<PermissionKey, boolean>>,
): Record<PermissionKey, boolean> {
  const base = rolePermissions[role] ?? makeDefaultRolePermissions()[role];
  const out = { ...base };
  if (overrides) {
    for (const p of PERMISSION_CATALOG) {
      if (typeof overrides[p.key] === 'boolean') {
        out[p.key] = overrides[p.key]!;
      }
    }
  }
  return out;
}
