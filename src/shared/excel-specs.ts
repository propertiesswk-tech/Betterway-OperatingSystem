/**
 * Betterway Mortgage Broker L.L.C — 17-Sheet Master Workbook Specification
 * Matches the live ExcelJS generator in src/server/domain/master-workbook.ts.
 */

export { EXCEL_SPECS, type ExcelSpec } from './mortgage/excel-specs';

export type VaultMaskingPolicy =
  | 'Role-Scoped Summary (No PII)'
  | 'Staff Directory (Active Roster)'
  | 'Hard Vault-Masked (Non-Owner Redacted)'
  | 'Phone Redacted (Always Masked)'
  | 'Owner & Admin Only'
  | 'Owner Only (Forensic Dossier)'
  | 'Public Catalog (All Staff)'
  | 'Actor-Scoped (Mortgage Application Policy)'
  | 'HR / Owner / Admin Only';

export interface MasterWorkbookSheetSpec {
  readonly index: number;
  readonly code: string;
  readonly sheetName: string;
  readonly title: string;
  readonly countKey?: string;
  readonly purpose: string;
  readonly columns: readonly string[];
  readonly vaultMaskingPolicy: VaultMaskingPolicy;
  readonly roleScope: string;
}

export const MASTER_WORKBOOK_17_SHEETS: readonly MasterWorkbookSheetSpec[] = [
  {
    index: 1,
    code: '01',
    sheetName: '01_Executive_Summary',
    title: 'Master Backup — Executive Summary',
    purpose: 'Live Asia/Dubai GST backup timestamp, CBUAE 3M EIBOR benchmark, and row counts across all operational sections.',
    columns: ['Betterway Mortgages OS — Master Backup Section', 'Live Record Count', 'Notes'],
    vaultMaskingPolicy: 'Role-Scoped Summary (No PII)',
    roleScope: 'Owner, Leadership & Advisors (role-scoped counts)',
  },
  {
    index: 2,
    code: '02',
    sheetName: '02_Staff_and_Roles',
    title: 'Staff Directory & Roles',
    countKey: 'Staff',
    purpose: 'Active staff roster with employee codes, corporate emails, designations, and active status.',
    columns: ['Emp Code', 'Name', 'Email', 'Designation', 'Active'],
    vaultMaskingPolicy: 'Staff Directory (Active Roster)',
    roleScope: 'Leadership & HR see full roster; Advisors see own row',
  },
  {
    index: 3,
    code: '03',
    sheetName: '03_Daily_Leads_CRM',
    title: 'Daily Leads CRM',
    countKey: 'Daily_Leads',
    purpose: 'Inbound & broker-sourced borrower leads with source channel, community, property value, and qualification status.',
    columns: ['Lead No', 'Client Name', 'Phone', 'Email', 'Source', 'Community', 'Property AED', 'Status'],
    vaultMaskingPolicy: 'Hard Vault-Masked (Non-Owner Redacted)',
    roleScope: 'Private clients are hidden from non-Owners; advisors see their own leads',
  },
  {
    index: 4,
    code: '04',
    sheetName: '04_12Step_Mortgage_Cases',
    title: '12-Step Mortgage Cases',
    countKey: 'Mortgage_Cases',
    purpose: 'Active and closed UAE residential & commercial mortgage files across all 12 workflow stages.',
    columns: ['Case No', 'Borrower', 'Phone', 'Stage', 'Property AED', 'Loan AED', 'DSA %', 'Gross DSA AED'],
    vaultMaskingPolicy: 'Phone Redacted (Always Masked)',
    roleScope: 'Leadership sees full desk; Advisors scoped to own assigned/created cases',
  },
  {
    index: 5,
    code: '05',
    sheetName: '05_Bank_Submissions',
    title: 'Bank Submissions',
    countKey: 'Bank_Submissions',
    purpose: 'Bank portal login references, offered rates, loan amounts, and underwriting decision statuses.',
    columns: ['Submission No', 'Case ID', 'Bank ID', 'Bank Portal Ref', 'Rate %', 'Loan AED', 'Status'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners, Office Admin & Operations Manager with Cases clearance',
  },
  {
    index: 6,
    code: '06',
    sheetName: '06_Valuations_Schedule',
    title: 'Valuations & Schedule',
    countKey: 'Valuations_Schedule',
    purpose: 'RERA-accredited property valuation instructions, appraised AED values, and scheduled client activities.',
    columns: ['Type', 'Ref / Subject', 'Valuer / Type', 'Appraised AED / Status', 'Date'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners, Office Admin & Operations Manager',
  },
  {
    index: 7,
    code: '07',
    sheetName: '07_Field_Visits_Meetings',
    title: 'Field Visits & Meetings',
    countKey: 'Field_Meetings',
    purpose: 'GPS-verified advisor field duty sessions, bank/developer visits, and forensic field reports.',
    columns: ['Kind', 'Ref / Session', 'Location', 'Status', 'Date'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners, Office Admin & Operations Manager',
  },
  {
    index: 8,
    code: '08',
    sheetName: '08_Fol_Noc_Disbursals',
    title: 'FOL, NOC & Disbursals',
    countKey: 'FOL_NOC_Disbursals',
    purpose: 'Final Offer Letter approvals, Developer e-NOCs, and forensic DLD Trustee closing dossiers.',
    columns: ['Record Kind', 'Ref / Dossier No', 'Client / Case', 'Amount AED', 'Status', 'Date'],
    vaultMaskingPolicy: 'Owner Only (Forensic Dossier)',
    roleScope: 'Closing forensic dossiers restricted strictly to Co-Owners; FOL visible to Owner/Admin',
  },
  {
    index: 9,
    code: '09',
    sheetName: '09_Manager_Cheques_Ledger',
    title: 'Manager’s Cheques Ledger',
    countKey: 'Manager_Cheques',
    purpose: 'Bank-issued and buyer-issued Manager’s Cheques prepared for DLD Trustee transfer appointments.',
    columns: ['Source', 'Cheque / Ref #', 'Bank', 'Payee', 'Amount AED', 'Status', 'Date'],
    vaultMaskingPolicy: 'Owner Only (Forensic Dossier)',
    roleScope: 'Closing cheque ledger restricted to Co-Owners; manager cheques visible to Owner/Admin',
  },
  {
    index: 10,
    code: '10',
    sheetName: '10_Advisor_DSA_Commissions',
    title: 'Advisor DSA Commissions',
    countKey: 'Advisor_Commissions',
    purpose: 'Pre-VAT Bank DSA gross commission, partner agency splits, advisor commission shares, and house net pool.',
    columns: ['Commission No', 'Advisor', 'Source', 'Gross Pre-VAT AED', 'Partner AED', 'Advisor AED', 'House AED', 'Status'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners & Finance see full ledger; Advisors see strictly their own commission rows',
  },
  {
    index: 11,
    code: '11',
    sheetName: '11_Tasks_Daily_ToDo',
    title: 'Tasks Daily To-Do',
    countKey: 'Daily_Tasks',
    purpose: 'Daily staff action items, follow-up deadlines, priorities, and completion status.',
    columns: ['Task ID', 'Title', 'Priority', 'Status', 'Due Date'],
    vaultMaskingPolicy: 'Actor-Scoped (Mortgage Application Policy)',
    roleScope: 'Owners/Admin see all tasks; staff see assigned or created tasks',
  },
  {
    index: 12,
    code: '12',
    sheetName: '12_Accounts_Invoices_VAT',
    title: 'Accounts & VAT Invoices',
    countKey: 'Invoices_VAT',
    purpose: 'FTA-compliant 5% VAT Tax Invoices, Bank Commission Claims, Proforma Invoices, and Credit Notes.',
    columns: ['Invoice No', 'Party / Counterparty', 'Subtotal AED', 'VAT AED', 'Total AED', 'Status', 'Date'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners & Finance clearance required',
  },
  {
    index: 13,
    code: '13',
    sheetName: '13_Partner_Agencies_ORN',
    title: 'Partner Agencies & ORN',
    countKey: 'Partner_Agencies',
    purpose: 'Registered Dubai/UAE real estate referral partner agencies, ORN credentials, and default referral split %.',
    columns: ['Code', 'Agency Name', 'ORN', 'Referral Split %', 'Status'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners, Office Admin & Operations Manager',
  },
  {
    index: 14,
    code: '14',
    sheetName: '14_Bank_APL_Catalog',
    title: 'Partner Banks & APL Catalog',
    countKey: 'Bank_APL_Catalog',
    purpose: '24 UAE Conventional & Islamic partner banks, approved freehold communities, and developer APL catalog.',
    columns: ['Entity Type', 'Code', 'Name', 'Emirate / Finance Type', 'Status'],
    vaultMaskingPolicy: 'Public Catalog (All Staff)',
    roleScope: 'Available to all authenticated staff members',
  },
  {
    index: 15,
    code: '15',
    sheetName: '15_Audit_and_Compliance',
    title: 'Audit & Regulatory Compliance',
    countKey: 'Compliance_Audit',
    purpose: 'CBUAE KYC verification records, goAML / AML filings, and immutable system audit trail events.',
    columns: ['Category', 'Reference / Entity', 'Action / Check', 'Result / Status', 'Timestamp'],
    vaultMaskingPolicy: 'Owner & Admin Only',
    roleScope: 'Owners, Office Admin & Compliance clearance',
  },
  {
    index: 16,
    code: '16',
    sheetName: '16_Case_Desk_Logins',
    title: 'Case Desk Logins',
    countKey: 'Case_Desk_Logins',
    purpose: 'Permanent BW-REF Mortgage Application records with client portal activation state and 12-stage progression.',
    columns: ['Ref ID', 'Created By', 'Channel', 'Pipeline Stage', 'Main Applicant', 'Portal Activated', 'Created Date'],
    vaultMaskingPolicy: 'Actor-Scoped (Mortgage Application Policy)',
    roleScope: 'Each person sees only the cases their role allows',
  },
  {
    index: 17,
    code: '17',
    sheetName: '17_Expenses_HR_Payroll',
    title: 'Expenses & HR Payroll Master',
    countKey: 'Expenses_HR',
    purpose: 'Office expenses, petty cash, the monthly salary of each person, and every salary paid with its month.',
    columns: ['Category', 'Code / Date / Month', 'Party / Employee', 'Amount AED', 'Status'],
    vaultMaskingPolicy: 'HR / Owner / Admin Only',
    roleScope: 'Expenses require Finance clearance; Employee payroll requires HR / Owner / Admin',
  },
] as const;
