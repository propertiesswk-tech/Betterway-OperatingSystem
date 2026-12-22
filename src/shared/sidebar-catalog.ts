/**
 * The one list of desks in the Betterway OS sidebar, App Launcher and Ctrl+K search.
 *
 * Order is the working order: the day's start, then the mortgage pipeline in its
 * 12-stage sequence, then company operations, HR, accounts, tools and settings.
 * Every desk appears once, under one folder, with one path. Icons and the
 * browser-only rules are added in `src/web/bw/nav.ts`; permissions live in
 * `NAV_ITEM_PERMISSIONS` (`src/shared/rbac-matrix.ts`).
 *
 * Item ids are stored in workspace UI customisations (hidden and renamed desks),
 * so a desk keeps its id when it moves folder.
 */

export const SIDEBAR_FOLDER_ORDER = Object.freeze([
  'my_day',
  'pipeline',
  'operations',
  'hr',
  'accounts',
  'tools',
  'settings',
] as const);

export type SidebarFolderId = (typeof SIDEBAR_FOLDER_ORDER)[number];

export interface SidebarCatalogItem {
  id: string;
  label: string;
  path: string;
  description: string;
  /** Pipeline stage(s) from the 12-stage board, e.g. '01' or '05–06'. */
  step?: string;
  keywords?: readonly string[];
  ownerOnly?: boolean;
  nonOwnerOnly?: boolean;
}

export interface SidebarCatalogFolder {
  id: SidebarFolderId;
  title: string;
  subtitle: string;
  items: readonly SidebarCatalogItem[];
}

export const SIDEBAR_CATALOG: readonly SidebarCatalogFolder[] = [
  {
    id: 'my_day',
    title: 'My Day',
    subtitle: 'Your home page, daily desk and team',
    items: [
      { id: 'sb-pin-owner', label: 'Owner Home', path: '/owner', ownerOnly: true, description: "Co-Owner home: today's approvals, staff and desk pulse." },
      { id: 'sb-pin-home', label: 'Home', path: '/home', nonOwnerOnly: true, description: 'Your home page with follow-ups and notifications.' },
      { id: 'sb-mw-advisor-desk', label: 'Advisor Desk', path: '/advisor-desk', description: "Today's borrower calls, follow-ups and desk tasks.", keywords: ['advisor', 'daily', 'tasks'] },
      { id: 'sb-pin-my-work', label: 'My Work', path: '/my-work', description: 'Your open tasks, and handover notes to and from colleagues.', keywords: ['tasks', 'handover', 'shift'] },
      { id: 'sb-pin-my-team', label: 'My Team', path: '/my-team', description: "Who is in, today's plan and team updates.", keywords: ['team', 'today', 'attendance'] },
    ],
  },
  {
    id: 'pipeline',
    title: 'Mortgage Pipeline',
    subtitle: 'Step by step, from the first call to client care (12-stage board)',
    items: [
      { id: 'sb-mw-pipeline', label: 'Deals Board', path: '/pipeline', step: '1–12', description: 'Every case on the 12-stage board, with the evidence each stage needs.', keywords: ['kanban', 'stages', 'cases', 'deals'] },
      { id: 'sb-crm-cold-calling', label: 'Cold Calling', path: '/cold-calling', step: '01', description: 'Call sheet, follow-ups and callbacks; turn a call into a lead.', keywords: ['outbound', 'follow-ups', 'callbacks'] },
      { id: 'sb-crm-calling-lists', label: 'Calling Lists', path: '/calling-lists', step: '01', description: 'Upload a file of numbers of any size, assign them for calling, and see what was reported on each one.', keywords: ['bulk', 'upload', 'excel', 'csv', 'assign', 'lead calling', 'numbers'] },
      { id: 'sb-crm-ledger', label: 'Leads & Enquiries', path: '/crm', step: '01', description: 'Every enquiry with its BW-REF number, source, routing and message templates.', keywords: ['leads', 'crm', 'bw-ref', 'enquiry', 'contacts', 'routing'] },
      { id: 'sb-mw-consultations', label: 'Consultations', path: '/e/bank_consultations', step: '02', description: 'Client and bank meetings for the fact-find.', keywords: ['meeting', 'fact-find'] },
      { id: 'sb-mw-mortgage-desk', label: 'Mortgage Desk', path: '/mortgage-desk', step: '02–03', description: 'CBUAE eligibility, then a 2–3 bank proposal for the client.', keywords: ['eligibility', 'dbr', 'ltv', 'proposal', 'banks', 'rates'] },
      { id: 'sb-mw-mandate-kfs', label: 'Mandate & KFS', path: '/e/client_mandates', step: '03', description: 'Client signs the mandate and Key Facts Statement for the chosen bank.', keywords: ['mandate', 'kfs'] },
      { id: 'sb-crm-client-vault', label: 'Client Documents', path: '/client-vault', step: '04', description: 'Collect and check the papers of the main applicant, each co-applicant and the property.', keywords: ['vault', 'kyc', 'papers', 'documents'] },
      { id: 'sb-mw-statement-check', label: 'CTO Statement Check', path: '/statement-check', step: '04', description: "The client's bank statements against the case: salary, debts, DBR, cash turnover and balances.", keywords: ['cto', 'bank statement', 'salary', 'dbr', 'average balance', 'turnover', 'requirements'] },
      { id: 'sb-ts-bank-forms', label: 'Bank Forms', path: '/bank-forms', step: '04', description: "Each bank's application forms, filled and signed in the editor.", keywords: ['application form', 'pdf'] },
      { id: 'sb-mw-case-logins', label: 'Case Logins', path: '/coordinator', step: '05–06', description: 'Submit the case to the bank and track it to pre-approval.', keywords: ['submit', 'bank login', 'pre-approval', 'aip', 'coordinator'] },
      { id: 'sb-mw-valuations', label: 'Valuations', path: '/e/case_valuations', step: '07', description: 'Book the bank valuation and log the valued amount.', keywords: ['valuation', 'inspection'] },
      { id: 'sb-mw-fol', label: 'Final Offer (FOL)', path: '/e/fol_records', step: '08', description: 'Final Offer Letters, their signing and expiry dates.', keywords: ['fol', 'offer letter'] },
      { id: 'sb-mw-noc', label: 'Developer NOC', path: '/e/developer_nocs', step: '09', description: 'Developer statement of account and mortgage NOC.', keywords: ['noc', 'soa', 'developer'] },
      { id: 'sb-mw-manager-cheques', label: 'Manager Cheques', path: '/e/manager_cheques', step: '10', description: "Bank manager's cheques for the transfer day.", keywords: ['cheque', 'trustee'] },
      { id: 'sb-mw-dld-transfer', label: 'DLD Transfer', path: '/e/dld_mortgage_filings', step: '10', description: 'DLD transfer and mortgage registration, then disbursal.', keywords: ['dld', 'transfer', 'disbursal', 'trustee'] },
      { id: 'sb-ac-commissions', label: 'Commissions', path: '/commissions', step: '11', description: 'Bank commission received, advisor splits and partner payouts.', keywords: ['dsa', 'commission', 'payout', 'split'] },
      { id: 'sb-mw-rate-reset', label: 'Rate-Reset Watch', path: '/e/rate_reset_schedules', step: '12', description: 'Client care: fixed-rate end dates and buy-out reviews.', keywords: ['client care', 'refinance', 'buyout'] },
      { id: 'sb-mw-refunds', label: 'Withdrawals & Refunds', path: '/e/deal_withdrawals', description: 'Cases withdrawn or declined at any step: client refunds and commission clawbacks.', keywords: ['withdrawal', 'refund', 'clawback', 'declined'] },
    ],
  },
  {
    id: 'operations',
    title: 'Company Operations',
    subtitle: 'Owners, management, calendar, calls and marketing',
    items: [
      { id: 'sb-op-decisions', label: 'Decisions', path: '/decisions', ownerOnly: true, description: '2-of-2 Co-Owner approvals: seals, deletions, master log and withdrawals.' },
      { id: 'sb-op-owner-suite', label: 'Owner Suite', path: '/owner-suite', ownerOnly: true, description: 'Executive matrix, next-day report, field visits and closing dossiers.' },
      { id: 'sb-op-dashboard', label: 'Dashboard', path: '/dashboard', description: 'Pipeline volume, bank mix and turnaround times.' },
      { id: 'sb-op-reports', label: 'Reports & MIS', path: '/reports', description: 'Excel MIS reports, VAT summaries and case login tables.', keywords: ['mis', 'excel', 'export'] },
      { id: 'sb-op-calendar', label: 'Calendar', path: '/calendar', description: 'Your tasks, valuation visits and offer letter expiry dates.' },
      { id: 'sb-op-inside', label: 'Betterway Inside', path: '/inside', description: 'Calls, team chat and WhatsApp lines.', keywords: ['chat', 'calls', 'whatsapp', 'messenger', 'dialer'] },
      { id: 'sb-op-meetings', label: 'Team Meetings', path: '/meetings', description: 'Video rooms and case review meetings.' },
      { id: 'sb-op-work-automations', label: 'Automations', path: '/automations', description: 'Reminders and escalations that run on their own.' },
      { id: 'sb-op-partner-agents', label: 'Partner Agents', path: '/partners', description: 'Referring real estate agencies, their plans and payouts.', keywords: ['partners', 'referral', 'agency'] },
      { id: 'sb-op-website-studio', label: 'Website Studio', path: '/website-studio', description: 'The public website: banners, rates and form intake.' },
      { id: 'sb-op-social-media', label: 'Social Media Hub', path: '/social-media', description: 'Post packs and staff posting across social networks.' },
      { id: 'sb-op-agreements', label: 'Agreements', path: '/e/contracts', description: 'Bank DSA, partner referral and service agreements with renewal dates.', keywords: ['contract', 'dsa', 'nda'] },
      { id: 'sb-op-company-records', label: 'Company Records', path: '/e/corporate_governance_items', description: 'Licences, registrations and governance records.' },
      { id: 'sb-op-delete-requests', label: 'Delete Requests', path: '/recycle-bin', description: 'Deleted records awaiting Co-Owner purge or restore.', keywords: ['recycle bin'] },
    ],
  },
  {
    id: 'hr',
    title: 'HR & Team',
    subtitle: 'Staff, attendance, documents and training',
    items: [
      { id: 'sb-op-team-hr', label: 'Team & HR 360°', path: '/team', description: 'Staff files, WPS payroll and end-of-service.', keywords: ['staff', 'payroll', 'wps', 'eosb'] },
      { id: 'sb-hr-desk', label: 'Leave & HR Documents', path: '/hr-desk', description: 'Ask for leave, approve leave, and issue salary certificates and commission slips.', keywords: ['leave', 'holiday', 'vacation', 'sick', 'salary certificate', 'commission slip'] },
      { id: 'sb-op-positions', label: 'Positions & Teams', path: '/e/positions', description: 'Positions, who holds them and how teams are built.' },
      { id: 'sb-op-reception-qr', label: 'Attendance QR', path: '/reception-qr', description: 'Reception QR check-in and the printable poster.', keywords: ['attendance', 'check-in', 'poster'] },
      { id: 'sb-op-field-visits', label: 'Field Visits GPS', path: '/field-duty', description: 'GPS check-in at banks, valuations and trustee offices.', keywords: ['field', 'gps', 'sos'] },
      { id: 'sb-hr-warnings', label: 'Warnings & Notices', path: '/warnings', description: 'Confidential staff warnings and HR notices.' },
      { id: 'sb-op-company-vault', label: 'Company & Staff Vault', path: '/company-vault', description: 'Company licences and staff documents with expiry alerts.', keywords: ['passport', 'visa', 'emirates id', 'licence', 'expiry'] },
      { id: 'sb-op-onboarding-kits', label: 'Onboarding & Brand Kits', path: '/onboarding-kits', description: 'Role onboarding kit, manuals and personal brand assets.', keywords: ['onboarding', 'handbook', 'signature'] },
      { id: 'sb-op-digital-cards', label: 'Digital Business Cards', path: '/digital-cards', description: 'QR business cards and email signatures.' },
      { id: 'sb-ts-academy', label: 'Mortgage Academy', path: '/academy', description: 'Training courses, videos and quizzes.', keywords: ['training', 'course', 'quiz'] },
    ],
  },
  {
    id: 'accounts',
    title: 'Accounts & Compliance',
    subtitle: 'Invoices, payments, expenses, VAT and compliance',
    items: [
      { id: 'sb-ac-invoices', label: 'Tax Invoices', path: '/e/invoices', description: 'VAT tax invoices and e-invoicing.', keywords: ['invoice', 'vat', 'pint'] },
      { id: 'sb-ac-invoice-studio', label: 'Invoice Studio', path: '/invoice-designer', description: 'Bilingual invoice, proforma and credit note layouts.' },
      { id: 'sb-ac-receipts', label: 'Receipts', path: '/e/receipts', description: 'Money received.' },
      { id: 'sb-ac-payments', label: 'Payments', path: '/e/payments', description: 'Bank commission settlements in, partner payments out.' },
      { id: 'sb-ac-bills', label: 'Bills', path: '/e/bills', description: 'Supplier bills to pay.' },
      { id: 'sb-ac-expenses', label: 'Expenses & Petty Cash', path: '/expenses', description: 'Company expenses, petty cash and receipts.' },
      { id: 'sb-ac-bank-matching', label: 'Bank Matching', path: '/finance/bank-import', description: 'Match bank statement lines to records.', keywords: ['reconciliation', 'statement'] },
      { id: 'sb-ac-pnl-vat', label: 'P&L & VAT 201', path: '/finance/year-end', description: 'Profit and loss, VAT 201 return and year end.' },
      { id: 'sb-ac-withdrawals', label: 'Owner Withdrawals', path: '/withdrawals', ownerOnly: true, description: 'Capital and profit withdrawal requests under 2-of-2 approval.' },
      { id: 'sb-ac-kyc-aml', label: 'KYC / AML Compliance', path: '/compliance', description: 'KYC, source-of-wealth screening and goAML reports.', keywords: ['aml', 'kyc', 'goaml'] },
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    subtitle: 'Documents, calculators and AI',
    items: [
      { id: 'sb-ac-doc-studio', label: 'Document Studio', path: '/studio', description: 'Company and mortgage templates filled from a case, as PDF or Word.', keywords: ['template', 'letter', 'pdf'] },
      { id: 'sb-ts-word', label: 'Word Studio', path: '/word-studio', description: 'Free-form letters and memos with Word import and PDF export.' },
      { id: 'sb-ts-pdf-ocr', label: 'PDF & OCR Tools', path: '/document-tools', description: 'Merge, split and watermark PDFs; read IDs and IBANs from images.', keywords: ['merge', 'split', 'ocr', 'scan'] },
      { id: 'sb-ac-files-esign', label: 'All Files & E-Signatures', path: '/documents', description: 'Every uploaded file and e-signature in one place.' },
      { id: 'sb-ts-calculators', label: 'Mortgage Calculators', path: '/calculators', description: 'EMI, DLD fees, buy-out, equity release and more.', keywords: ['emi', 'dld', 'calculator'] },
      { id: 'sb-ts-ai', label: 'In-House AI', path: '/ai', description: 'AI assistant with client details masked.', keywords: ['ai', 'copilot', 'translate'] },
      { id: 'sb-ts-lists', label: 'Custom Lists', path: '/lists', description: 'Your own trackers, such as bank RM contacts.' },
      { id: 'sb-ts-mobile', label: 'Mobile Apps', path: '/mobile-apps', description: 'Install the Betterway OS and Inside phone apps.' },
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'Company settings, staff access and system',
    items: [
      { id: 'sb-ts-company-settings', label: 'Company Settings', path: '/admin/settings', description: 'Company details, work hours, HR and VAT policies.' },
      { id: 'sb-ts-staff-accounts', label: 'Staff Accounts', path: '/admin/users', description: 'Staff logins, roles and passwords.', keywords: ['users', 'password', 'accounts'] },
      { id: 'sb-ts-roles', label: 'Roles & Access', path: '/admin/roles', description: 'What each role and person can open.', keywords: ['permissions', 'rbac'] },
      { id: 'sb-ts-integrations', label: 'Integrations', path: '/integrations', description: 'AI helper, Google, lead sources, e-signature, calendars and bank rate feeds.' },
      { id: 'sb-ts-customise', label: 'Customise UI', path: '/customise-ui', description: 'Rename or hide desks, sections, form fields and columns.' },
      { id: 'sb-ts-backups', label: 'Backups & Excel Export', path: '/admin/backup', description: 'Database snapshots and the master Excel workbook.' },
      { id: 'sb-ts-audit', label: 'Change History', path: '/admin/audit', description: 'Who logged in, approved, printed or exported what.', keywords: ['audit', 'log'] },
    ],
  },
];

/** Every desk once, in sidebar order. */
export const SIDEBAR_CATALOG_ITEMS: readonly SidebarCatalogItem[] = SIDEBAR_CATALOG.flatMap((f) => f.items);
