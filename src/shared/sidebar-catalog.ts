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
    subtitle: 'Your home page, daily work and team',
    items: [
      { id: 'sb-pin-owner', label: 'Owner Home', path: '/owner', ownerOnly: true, description: "What waits for your decision, and how the day goes." },
      { id: 'sb-pin-home', label: 'Home', path: '/home', nonOwnerOnly: true, description: 'Your home page with follow-ups and notifications.' },
      { id: 'sb-pin-check-in', label: 'Check In', path: '/check-in', description: 'Start and end your day with a live photo and your location, at the office or outside.', keywords: ['attendance', 'check in', 'check out', 'photo', 'badge'] },
      { id: 'sb-mw-advisor-desk', label: 'Advisor Desk', path: '/advisor-desk', description: "Today’s client calls, follow-ups and tasks.", keywords: ['advisor', 'daily', 'tasks'] },
      { id: 'sb-pin-my-work', label: 'My Work', path: '/my-work', description: 'Your open tasks, and handover notes to and from colleagues.', keywords: ['tasks', 'handover', 'shift'] },
      { id: 'sb-pin-daily-work', label: 'Daily Work & Plan', path: '/daily-work', description: 'Write what you did today and your plan for the next working day.', keywords: ['daily', 'plan', 'report', 'tomorrow'] },
      { id: 'sb-pin-my-team', label: 'My Team', path: '/my-team', description: 'Your team today, what each person has open and did, questions to staff, and reports to the Owners.', keywords: ['team', 'today', 'attendance', 'activity', 'report', 'follow up', 'question'] },
      { id: 'sb-pin-my-expenses', label: 'My Expenses', path: '/my-expenses', description: 'Money you spent for the company: send the receipt, get it approved and paid back.', keywords: ['expense', 'claim', 'receipt', 'petty cash'] },
    ],
  },
  {
    id: 'pipeline',
    title: 'Leads & Cases',
    subtitle: 'Step by step, from the first call to client care (12 steps)',
    items: [
      { id: 'sb-mw-pipeline', label: 'All Mortgage Cases', path: '/pipeline', step: '1–12', description: 'Every case in its step, with the papers each step needs.', keywords: ['kanban', 'stages', 'cases', 'deals'] },
      { id: 'sb-mw-case-groups', label: 'Case Groups', path: '/case-groups', step: '1–12', description: 'One group for one case: its people, their updates and who does what by which day.', keywords: ['group', 'team', 'updates', 'follow up', 'discussion', 'chat'] },
      { id: 'sb-crm-cold-calling', label: 'Cold Calling', path: '/cold-calling', step: '01', description: 'The numbers given to you: call, report, set a callback, and turn a call into a lead.', keywords: ['outbound', 'follow-ups', 'callbacks'] },
      { id: 'sb-crm-calling-lists', label: 'Bulk Sheets', path: '/calling-lists', step: '01', description: 'Upload a file of numbers of any size, assign them for calling, and see what was reported on each one.', keywords: ['bulk', 'upload', 'excel', 'csv', 'assign', 'lead calling', 'numbers'] },
      { id: 'sb-crm-ledger', label: 'Leads', path: '/crm', step: '01', description: 'Every enquiry with its BW-REF number, source, routing and message templates.', keywords: ['leads', 'crm', 'bw-ref', 'enquiry', 'contacts', 'routing'] },
      { id: 'sb-crm-enquiries', label: 'Enquiries', path: '/enquiries', step: '01', description: 'Everything people send from the website, live chat, Partner Hub and client portal. Answer it here within the hour.', keywords: ['website', 'live chat', 'partner', 'hub', 'message', 'inbox'] },
      { id: 'sb-crm-assign-work', label: 'Assign Work', path: '/assign-work', step: '01', description: 'Give numbers to call, leads and enquiries to anyone in any department, or keep them for yourself.', keywords: ['assign', 'give', 'hand over', 'reassign', 'share', 'distribute', 'calling', 'leads'] },
      { id: 'sb-crm-team-leads', label: 'Team Leads', path: '/team-leads', step: '01', description: 'Every lead and calling number given to your people, and what happened with each one.', keywords: ['team', 'assigned', 'follow-up'] },
      { id: 'sb-mw-consultations', label: 'Consultations', path: '/e/bank_consultations', step: '02', description: 'Client and bank meetings for the fact-find.', keywords: ['meeting', 'fact-find'] },
      { id: 'sb-mw-mortgage-desk', label: 'Eligibility & Bank Offers', path: '/mortgage-desk', step: '02–03', description: 'How much the client can borrow under Central Bank rules, then a comparison of 2 or 3 banks.', keywords: ['eligibility', 'dbr', 'ltv', 'proposal', 'banks', 'rates'] },
      { id: 'sb-mw-mandate-kfs', label: 'Client Agreement & KFS', path: '/e/client_mandates', step: '03', description: 'The client signs our agreement and the Key Facts Statement (KFS) for the chosen bank.', keywords: ['mandate', 'kfs'] },
      { id: 'sb-crm-client-vault', label: 'Client Documents', path: '/client-vault', step: '04', description: 'Collect and check the papers of the main applicant, each co-applicant and the property.', keywords: ['vault', 'kyc', 'papers', 'documents'] },
      { id: 'sb-mw-statement-check', label: 'Bank Statement Check', path: '/statement-check', step: '04', description: "The client's bank statements against the case: salary, debts, DBR, cash turnover and balances.", keywords: ['cto', 'bank statement', 'salary', 'dbr', 'average balance', 'turnover', 'requirements'] },
      { id: 'sb-ts-bank-forms', label: 'Bank Forms', path: '/bank-forms', step: '04', description: "Each bank's application forms, filled and signed in the editor.", keywords: ['application form', 'pdf'] },
      { id: 'sb-mw-case-logins', label: 'Mortgage Applications', path: '/coordinator', step: '05–06', description: 'Submit the case to the bank and track it to pre-approval.', keywords: ['submit', 'bank login', 'pre-approval', 'aip', 'coordinator'] },
      { id: 'sb-mw-valuations', label: 'Valuations', path: '/e/case_valuations', step: '07', description: 'Book the bank valuation and log the valued amount.', keywords: ['valuation', 'inspection'] },
      { id: 'sb-mw-fol', label: 'Final Offer (FOL)', path: '/e/fol_records', step: '08', description: 'Final Offer Letters, their signing and expiry dates.', keywords: ['fol', 'offer letter'] },
      { id: 'sb-mw-noc', label: 'Developer NOC', path: '/e/developer_nocs', step: '09', description: 'Developer statement of account and mortgage NOC.', keywords: ['noc', 'soa', 'developer'] },
      { id: 'sb-mw-manager-cheques', label: 'Manager’s Cheques', path: '/e/manager_cheques', step: '10', description: "Bank manager's cheques for the transfer day.", keywords: ['cheque', 'trustee'] },
      { id: 'sb-mw-dld-transfer', label: 'Property Transfer (DLD)', path: '/e/dld_mortgage_filings', step: '10', description: 'Property transfer and mortgage registration at the Land Department, then the loan is released.', keywords: ['dld', 'transfer', 'disbursal', 'trustee'] },
      { id: 'sb-ac-commissions', label: 'Commissions', path: '/commissions', step: '11', description: 'Bank commission received, advisor splits and partner payouts.', keywords: ['dsa', 'commission', 'payout', 'split'] },
      { id: 'sb-mw-rate-reset', label: 'Fixed Rate Ending', path: '/e/rate_reset_schedules', step: '12', description: 'Clients whose fixed rate ends soon, so you can call them about a better rate.', keywords: ['client care', 'refinance', 'buyout'] },
      { id: 'sb-mw-refunds', label: 'Cancelled Cases & Refunds', path: '/e/deal_withdrawals', description: 'Cases that stopped at any step: refunds to the client and commission returned to the bank.', keywords: ['withdrawal', 'refund', 'clawback', 'declined'] },
    ],
  },
  {
    id: 'operations',
    title: 'Company Operations',
    subtitle: 'Owners, management, calendar, calls and marketing',
    items: [
      { id: 'sb-op-decisions', label: 'Decisions', path: '/decisions', ownerOnly: true, description: 'Requests that both Co-Owners must approve: company seal, deletions and withdrawals.' },
      { id: 'sb-op-owner-suite', label: 'Company Overview', path: '/owner-suite', ownerOnly: true, description: 'All cases, next-day report, visits and finished cases in one place.' },
      { id: 'sb-op-dashboard', label: 'Dashboard', path: '/dashboard', description: 'How many cases, with which banks, and how long they take.' },
      { id: 'sb-op-reports', label: 'Reports', path: '/reports', description: 'Excel reports, VAT summaries and mortgage application tables.', keywords: ['mis', 'excel', 'export'] },
      { id: 'sb-op-calendar', label: 'Calendar', path: '/calendar', description: 'Your tasks, valuation visits and offer letter expiry dates.' },
      { id: 'sb-op-inside', label: 'Betterway Inside', path: '/inside', description: 'Calls, team chat and WhatsApp lines.', keywords: ['chat', 'calls', 'whatsapp', 'messenger', 'dialer'] },
      { id: 'sb-op-meetings', label: 'Team Meetings', path: '/meetings', description: 'Video rooms and case review meetings.' },
      { id: 'sb-op-work-automations', label: 'Automations', path: '/automations', description: 'Reminders that are sent on their own.' },
      { id: 'sb-op-partner-agents', label: 'Partner Agents', path: '/partners', description: 'Referring real estate agencies, their plans and payouts.', keywords: ['partners', 'referral', 'agency'] },
      { id: 'sb-op-website-studio', label: 'Website', path: '/website-studio', description: 'The public website: banners, rates and form intake.' },
      { id: 'sb-op-social-media', label: 'Social Media', path: '/social-media', description: 'Post packs and staff posting across social networks.' },
      { id: 'sb-op-agreements', label: 'Agreements', path: '/e/contracts', description: 'Bank DSA, partner referral and service agreements with renewal dates.', keywords: ['contract', 'dsa', 'nda'] },
      { id: 'sb-op-company-records', label: 'Company Records', path: '/e/corporate_governance_items', description: 'Trade licence, registrations and company papers.' },
      { id: 'sb-op-delete-requests', label: 'Delete Requests', path: '/recycle-bin', description: 'Deleted records waiting for the Owners to remove or restore them.', keywords: ['recycle bin'] },
    ],
  },
  {
    id: 'hr',
    title: 'HR & Team',
    subtitle: 'Staff, attendance, documents and training',
    items: [
      { id: 'sb-op-team-hr', label: 'Staff & Salaries', path: '/team', description: 'Staff files, monthly salaries (WPS) and end-of-service pay.', keywords: ['staff', 'payroll', 'wps', 'eosb'] },
      { id: 'sb-hr-desk', label: 'Leave & HR Documents', path: '/hr-desk', description: 'Ask for leave, approve leave, and issue salary certificates and commission slips.', keywords: ['leave', 'holiday', 'vacation', 'sick', 'salary certificate', 'commission slip'] },
      { id: 'sb-op-positions', label: 'Positions', path: '/e/positions', description: 'Who holds each position and who reports to whom.' },
      { id: 'sb-hr-attendance-sheet', label: 'Attendance Sheet', path: '/attendance-sheet', description: 'The month in one table: present, late, absent, leave and holidays for each person.', keywords: ['attendance', 'late', 'absent', 'month', 'holiday'] },
      { id: 'sb-hr-check-ins', label: 'Check-ins to Approve', path: '/check-ins', description: 'Check-ins and visits that wait for a manager, each with its photo and place, and the office internet.', keywords: ['approve', 'check-in', 'photo', 'visits', 'wifi', 'office internet'] },
      { id: 'sb-hr-pay-salaries', label: 'Pay Salaries', path: '/pay-salaries', description: 'Check, approve and pay each month’s salaries. The figures come from the attendance sheet.', keywords: ['salary', 'payroll', 'payslip', 'wps', 'pay', 'advance', 'bonus'] },
      { id: 'sb-op-reception-qr', label: 'Attendance QR', path: '/reception-qr', description: 'The reception screen with the changing check-in code, and the printable poster.', keywords: ['attendance', 'check-in', 'poster'] },
      { id: 'sb-op-field-visits', label: 'Bank & Client Visits', path: '/field-duty', description: 'Visits to banks, clients and trustee offices, with location and a live photo on arrival.', keywords: ['field', 'gps', 'sos'] },
      { id: 'sb-hr-warnings', label: 'Warnings & Notices', path: '/warnings', description: 'Your own warnings and notices to read and accept. HR writes them here.' },
      { id: 'sb-op-company-vault', label: 'Company & Staff Documents', path: '/company-vault', description: 'Company licences and staff documents, with a reminder before they expire.', keywords: ['passport', 'visa', 'emirates id', 'licence', 'expiry'] },
      { id: 'sb-op-onboarding-kits', label: 'New Staff Guide & Brand Files', path: '/onboarding-kits', description: 'Role onboarding kit, manuals and personal brand assets.', keywords: ['onboarding', 'handbook', 'signature'] },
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
      { id: 'sb-ac-invoice-studio', label: 'Invoice Design', path: '/invoice-designer', description: 'Bilingual invoice, proforma and credit note layouts.' },
      { id: 'sb-ac-receipts', label: 'Receipts', path: '/e/receipts', description: 'Money received.' },
      { id: 'sb-ac-payments', label: 'Payments', path: '/e/payments', description: 'Payments to suppliers and partners.' },
      { id: 'sb-ac-bills', label: 'Bills', path: '/e/bills', description: 'Supplier bills to pay.' },
      { id: 'sb-ac-expenses', label: 'Expenses & Petty Cash', path: '/expenses', description: 'Company expenses, petty cash and staff claims to approve and pay.' },
      { id: 'sb-ac-bank-matching', label: 'Bank Statement Matching', path: '/finance/bank-import', description: 'Match bank statement lines to records.', keywords: ['reconciliation', 'statement'] },
      { id: 'sb-ac-pnl-vat', label: 'Profit & Loss and VAT', path: '/finance/year-end', description: 'Profit and loss, VAT 201 return and year end.' },
      { id: 'sb-ac-withdrawals', label: 'Owner Withdrawals', path: '/withdrawals', ownerOnly: true, description: 'Capital and profit withdrawals. Both Co-Owners must approve.' },
      { id: 'sb-ac-kyc-aml', label: 'Client Checks (KYC / AML)', path: '/compliance', description: 'Client identity checks, source of funds and goAML reports.', keywords: ['aml', 'kyc', 'goaml'] },
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    subtitle: 'Documents, calculators and AI',
    items: [
      { id: 'sb-ac-doc-studio', label: 'Letters & Templates', path: '/studio', description: 'Company and mortgage templates filled from a case, as PDF or Word.', keywords: ['template', 'letter', 'pdf'] },
      { id: 'sb-ts-word', label: 'Write a Letter', path: '/word-studio', description: 'Write a letter or memo, open a Word file, save as PDF.' },
      { id: 'sb-ts-pdf-ocr', label: 'PDF & Scan Tools', path: '/document-tools', description: 'Merge, split and watermark PDFs; read IDs and IBANs from images.', keywords: ['merge', 'split', 'ocr', 'scan'] },
      { id: 'sb-ac-files-esign', label: 'All Files & E-Signatures', path: '/documents', description: 'Every uploaded file and e-signature in one place.' },
      { id: 'sb-ts-calculators', label: 'Mortgage Calculators', path: '/calculators', description: 'EMI, DLD fees, buy-out, equity release and more.', keywords: ['emi', 'dld', 'calculator'] },
      { id: 'sb-ts-amortization', label: 'Amortization Sheet', path: '/amortization', description: 'Every monthly payment for three banks side by side, with buying costs. Change it, save it, print it or open it in Excel.', keywords: ['amortization', 'schedule', 'excel', 'emi', 'loan', 'bank'] },
      { id: 'sb-ts-ai', label: 'AI Assistant', path: '/ai', description: 'AI assistant with client details masked.', keywords: ['ai', 'copilot', 'translate'] },
      { id: 'sb-ts-lists', label: 'My Lists', path: '/lists', description: 'Your own trackers, such as bank RM contacts.' },
      { id: 'sb-ts-mobile', label: 'Mobile Apps', path: '/mobile-apps', description: 'Install the Betterway OS and Inside phone apps.' },
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'Company settings, staff access and system',
    items: [
      { id: 'sb-ts-company-settings', label: 'Company Settings', path: '/admin/settings', description: 'Company details, work hours, HR and VAT policies.' },
      { id: 'sb-ts-staff-accounts', label: 'Staff Accounts', path: '/admin/users', description: 'Staff logins, roles and passwords. Owners also switch the demo account on here.', keywords: ['users', 'password', 'accounts', 'demo', 'practise', 'training'] },
      { id: 'sb-ts-roles', label: 'Roles & Access', path: '/admin/roles', description: 'What each role and person can open.', keywords: ['permissions', 'rbac'] },
      { id: 'sb-ts-integrations', label: 'Integrations', path: '/integrations', description: 'AI helper, Google, lead sources, e-signature, calendars and bank rate feeds.' },
      { id: 'sb-ts-customise', label: 'Change the Layout', path: '/customise-ui', description: 'Rename or hide desks, sections, form fields and columns.' },
      { id: 'sb-ts-backups', label: 'Backups & Excel Export', path: '/admin/backup', description: 'Database snapshots and the master Excel workbook.' },
      { id: 'sb-ts-audit', label: 'Change History', path: '/admin/audit', description: 'Who logged in, approved, printed or exported what.', keywords: ['audit', 'log'] },
    ],
  },
];

/** Every desk once, in sidebar order. */
export const SIDEBAR_CATALOG_ITEMS: readonly SidebarCatalogItem[] = SIDEBAR_CATALOG.flatMap((f) => f.items);
