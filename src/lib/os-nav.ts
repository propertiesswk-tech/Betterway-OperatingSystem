/**
 * Betterway OS navigation — same sections, order, names and placement as SWKOS (`src/web/swk/nav.ts`),
 * pointed at the Betterway mortgage pages. One section = one app on the launcher and one sidebar;
 * its items are the sidebar links and the numbered workflow steps above each page.
 */
import {
  Handshake,
  BadgeCheck,
  BellRing,
  Banknote,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Contact,
  Crown,
  Database,
  ExternalLink,
  FileCheck2,
  FileCode2,
  FileLock2,
  Lock,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Flame,
  Gavel,
  Globe,
  HandCoins,
  History,
  Home,
  KanbanSquare,
  Landmark,
  Languages,
  LayoutDashboard,
  ListChecks,
  Mail,
  MapPin,
  MessageCircle,
  MessagesSquare,
  Navigation,
  Palette,
  Percent,
  PhoneCall,
  Plane,
  QrCode,
  Radio,
  Receipt,
  Scale,
  ScanText,
  Search,
  Settings,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Target,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Video,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from '@/components/ui/icons';

/** Who may open an item. Mirrors the access the old top bar applied. */
export type NavAccess = 'all' | 'owner' | 'admin' | 'pipeline' | 'website';
export type NavItem = { label: string; to: string; icon: LucideIcon; access?: NavAccess; desc?: string; group?: string };
export type NavSection = { key: string; label: string; items: NavItem[] };
export type AppTone = 'navy' | 'champ' | 'oasis' | 'ocean' | 'dune' | 'plum';
export type NavUser = { role?: string | null; isOwner?: boolean | null } | null | undefined;

export const LAUNCHER_CATEGORIES: Array<{ id: string; title: string; subtitle: string; keys: string[] }> = [
  {
    id: 'crm',
    title: 'Clients & mortgage cases',
    subtitle: 'End-to-end borrower flow with permanent Ref # across Cold Calling, Leads, Eligibility/Proposals, Case Logins and Disbursal',
    keys: ['cold_calling', 'clients', 'mortgage_desk', 'pipeline', 'sales'],
  },
  {
    id: 'internal',
    title: 'Dashboard, Owner & team chat',
    subtitle: 'Live lead status (Creator, Manager & Owner), daily team status, internal chat and office phone',
    keys: ['dashboard', 'shabib_corner', 'command', 'inside'],
  },
  {
    id: 'erp',
    title: 'Money, documents & compliance',
    subtitle: 'All-time expense sheets & petty cash reports, tax invoices, commissions, client documents, records and CBUAE compliance',
    keys: ['expenses', 'finance', 'vault', 'master_log', 'compliance'],
  },
  {
    id: 'hrm',
    title: 'Team & field',
    subtitle: 'Staff directory, QR attendance, leave, visas, WPS payroll and GPS field visits',
    keys: ['team', 'field'],
  },
  {
    id: 'social',
    title: 'Website & social',
    subtitle: 'Public website rates, offers, campaigns and social media publishing',
    keys: ['website'],
  },
  {
    id: 'tools',
    title: 'Tools & settings',
    subtitle: 'Word & PDF studio, 12 mortgage calculators, AI playbook and company settings',
    keys: ['tools', 'ai_lab', 'admin'],
  },
];

export const NAV: NavSection[] = [
  {
    key: 'cold_calling',
    label: 'Cold Calling',
    items: [
      { label: 'Cold Calling Sheet', to: '/os/cold-calling', icon: PhoneCall, access: 'pipeline', desc: 'Dial numbers, log inline remarks, bulk paste & generate permanent-Ref leads' },
      { label: 'Cold Calling Follow-Ups', to: '/os/cold-calling/followups', icon: CalendarClock, access: 'pipeline', desc: 'Dedicated follow-up desk for callbacks, overdue alerts & lead conversion' },
    ],
  },
  {
    key: 'expenses',
    label: 'Expenses & Reports',
    items: [
      { label: 'Expenses', to: '/os/expenses', icon: Receipt, desc: 'Personal claims, all-staff Owner desk, company expense sheet & petty cash' },
      { label: 'Expense reports', to: '/os/expenses?tab=reports', icon: FileSpreadsheet, desc: 'All-time monthly breakdown, category spend, staff totals & letterhead exports' },
      { label: 'Company Expense Sheet', to: '/os/expenses?tab=company_sheet', icon: Building2, access: 'admin', desc: 'Company operating spend & UAE 5% input VAT ledger' },
      { label: 'Petty Cash Cashbook', to: '/os/expenses?tab=petty_cash', icon: Wallet, access: 'admin', desc: 'Live running cash-in-hand float & vouchers' },
    ],
  },
  {
    key: 'inside',
    label: 'Betterway Inside',
    // Chat, WhatsApp, calls and assigned leads live in the separate Inside app, not in the OS.
    items: [
      { label: 'Open Betterway Inside', to: '/inside', icon: ExternalLink, desc: 'Team chat, client WhatsApp, calling and assigned leads, in one app' },
    ],
  },
  {
    key: 'shabib_corner',
    label: 'Owner',
    items: [
      // 1. Owner Overview & Approvals
      { group: '1. Owner Overview', label: 'Owner Home', to: '/os/place', icon: Home, access: 'owner', desc: 'Team to-dos and today’s numbers' },
      { group: '1. Owner Overview', label: 'Decisions', to: '/os/corner?tab=approvals', icon: CheckCheck, access: 'owner', desc: 'Approve or reject every request in one list' },
      { group: '1. Owner Overview', label: 'Owner Workspace', to: '/os/corner', icon: Crown, access: 'owner', desc: '1–12 mortgage playbook and executive Kanban' },

      // 2. Team & Daily Operations
      { group: '2. Daily Team & Field', label: 'Next-Day Plan & Report', to: '/os/place?tab=daily-plan', icon: ListChecks, access: 'owner', desc: 'Daily staff plans and end-of-day reports' },
      { group: '2. Daily Team & Field', label: 'Verified Field Meetings', to: '/os/place?tab=visits', icon: MapPin, access: 'owner', desc: 'Bank, valuation and developer visits with GPS' },

      // 3. Private Deals & Disbursals
      { group: '3. Private Deals & Disbursals', label: 'Private Deals', to: '/os/corner?tab=fasttrack', icon: Flame, access: 'owner', desc: 'Urgent and VIP cases only the Owner sees' },
      { group: '3. Private Deals & Disbursals', label: 'Disbursal Closing Files', to: '/os/place?tab=closings', icon: ClipboardCheck, access: 'owner', desc: 'Step-by-step files and cheques for each closing' },
      { group: '3. Private Deals & Disbursals', label: 'Bulk Client Upload', to: '/os/corner?tab=bulkai', icon: FileSpreadsheet, access: 'owner', desc: 'Import a sheet or WhatsApp list into leads' },

      // 4. Owner Vault, Docs, KYC & APL
      { group: '4. Vault, Docs & APL', label: 'Owner & Client Vault', to: '/os/place?tab=vault', icon: FileLock2, access: 'owner', desc: 'Passports, Emirates IDs, statements and FOL files' },
      { group: '4. Vault, Docs & APL', label: 'Mortgage Forms & KYC', to: '/os/place?tab=legal', icon: FileSignature, access: 'owner', desc: 'Salaried & Self-Employed KYC forms, mandates and KFS' },
      { group: '4. Vault, Docs & APL', label: 'APL Projects & Brochures', to: '/os/place?tab=catalog', icon: Building2, access: 'owner', desc: 'Bank-approved projects and client brochures' },
      { group: '4. Vault, Docs & APL', label: 'Company Records & Banks', to: '/os/place?tab=records', icon: Database, access: 'owner', desc: 'Partner banks, developers, communities and branches' },

      // 5. Live Bank Rates, CTO & Average Balance
      { group: '5. Live Rates & Credit Tools', label: 'Live Bank Rates & Sync', to: '/os/place?tab=rates', icon: Landmark, access: 'owner', desc: 'Updated 14-bank rates, live FX & EIBOR sync' },
      { group: '5. Live Rates & Credit Tools', label: 'Income & balance tools', to: '/os/place?tab=credit-tools', icon: Calculator, access: 'owner', desc: 'Required client info, 6M CTO & daily average balance' },

      // 6. Finance, Commissions & VAT
      { group: '6. Finance & Accounts', label: 'Commissions & Expenses', to: '/os/place?tab=commissions', icon: Percent, access: 'owner', desc: 'Bank DSA payouts, advisor shares and expenses' },
      { group: '6. Finance & Accounts', label: 'Combined Accounts & VAT', to: '/os/corner?tab=vat', icon: Wallet, access: 'owner', desc: 'Profit, loss and UAE VAT 201 including private deals' },
    ],
  },
  {
    key: 'command',
    label: 'Team today',
    items: [
      { label: 'Team today', to: '/os/command-center', icon: Radio, access: 'pipeline', desc: 'Who is in, cases by stage, tasks and alerts' },
      { label: 'Operations records', to: '/os/command-center?tab=operations', icon: ShieldCheck, access: 'pipeline', desc: 'Daily reports, NOCs, commissions and controls' },
      { label: 'Manager approvals', to: '/os/command-center?tab=approvals', icon: CheckCheck, access: 'pipeline', desc: 'Requests waiting for a Manager' },
      { label: 'Delete requests', to: '/os/command-center?tab=delete_bin', icon: Trash2, access: 'pipeline', desc: 'Deletions waiting for the Owner' },
      { label: 'Calendar', to: '/os/command-center?tab=calendar', icon: CalendarCheck, access: 'pipeline', desc: 'Valuations, FOL signings and trustee appointments' },
    ],
  },
  {
    key: 'dashboard',
    label: 'Dashboard',
    items: [
      { label: 'Business dashboard', to: '/os/dashboard', icon: LayoutDashboard, desc: 'Cases by stage, disbursals, commissions, tasks and alerts' },
      { label: 'Executive overview', to: '/os/executive', icon: Crown, access: 'owner', desc: 'Owner view across the whole company' },
    ],
  },
  {
    key: 'master_log',
    label: 'Company records',
    items: [
      { label: 'Company records', to: '/os/master-log', icon: Database, access: 'admin', desc: 'Core lists of the company; changes need Owner approval' },
      { label: 'Partner banks & APL', to: '/os/master-log/banks', icon: Landmark, access: 'admin', desc: '24 UAE partner banks and approved project lists' },
      { label: 'Communities', to: '/os/master-log/communities', icon: MapPin, access: 'admin', desc: 'Dubai and UAE communities' },
      { label: 'Developers', to: '/os/master-log/developers', icon: Building2, access: 'admin', desc: 'Master developers, NOC portals and escrow banks' },
      { label: 'Branches', to: '/os/master-log/office_branches', icon: Building2, access: 'admin', desc: 'Offices, Wi-Fi and location area for check-in' },
      { label: 'Departments', to: '/os/master-log/departments', icon: Users, access: 'admin', desc: 'Management, advisory, coordination, HR and accounts' },
      { label: 'Payment plans', to: '/os/master-log/offplan_payment_plans', icon: CalendarClock, access: 'admin', desc: 'Off-plan and handover payment plans' },
    ],
  },
  {
    key: 'pipeline',
    label: 'Deals board',
    items: [
      { label: 'Deals board', to: '/os/pipeline', icon: KanbanSquare, access: 'pipeline', desc: 'Every mortgage case by stage, from enquiry to disbursal' },
      { label: 'My day log', to: '/os/pipeline?tab=daylog', icon: ClipboardList, access: 'pipeline', desc: 'Briefings, presentations, B2B tie-ups, documents, visits, calls and new contacts of the day' },
    ],
  },
  {
    key: 'clients',
    label: 'CRM',
    items: [
      { label: 'Leads & Enquiries', to: '/os/crm', icon: UserPlus, access: 'pipeline', desc: 'Daily enquiries, routing and assigned clients' },
      { label: 'Contacts & Clients', to: '/os/crm?tab=contacts', icon: Users, access: 'pipeline', desc: 'Borrowers, co-borrowers and guarantors' },
      { label: 'Client vault', to: '/os/crm?tab=vault', icon: ShieldCheck, access: 'pipeline', desc: 'Private client database; hand out leads with numbers hidden' },
      { label: 'My deals', to: '/os/crm?tab=assigned', icon: Briefcase, access: 'pipeline', desc: 'Cases given to me; call without seeing the number' },
      { label: 'WhatsApp', to: '/os/crm?tab=whatsapp', icon: MessageCircle, access: 'pipeline', desc: 'Live client WhatsApp threads' },
      { label: 'Email Inbox', to: '/os/crm?tab=email', icon: Mail, access: 'pipeline', desc: 'Client email inbox' },
      { label: 'Follow-Ups & Calls', to: '/os/crm?tab=followups', icon: CalendarCheck, access: 'pipeline', desc: 'Callbacks, meetings and activity log' },
      { label: 'Opportunities', to: '/os/crm?tab=opportunities', icon: Target, access: 'pipeline', desc: 'Qualified borrower requirements' },
      { label: 'Lead assignment rules', to: '/os/crm?tab=routing', icon: History, access: 'pipeline', desc: 'Who gets which new lead automatically' },
    ],
  },
  {
    key: 'mortgage_desk',
    label: 'Mortgage Desk',
    items: [
      { label: 'Mortgage desk', to: '/os/mortgage-desk', icon: FileSpreadsheet, access: 'pipeline', desc: '3-bank proposal maker' },
      { label: 'Eligibility', to: '/os/mortgage-desk?tab=matcher', icon: Zap, access: 'pipeline', desc: 'Which banks can lend, by CBUAE rules' },
      { label: 'Statements & DBR', to: '/os/mortgage-desk?tab=statement', icon: FileText, access: 'pipeline', desc: 'DBR, credit-card reducer and statements' },
      { label: 'Valuations', to: '/os/mortgage-desk?tab=schedule', icon: CalendarClock, access: 'pipeline', desc: 'Valuation schedule and bank deadlines' },
      { label: 'Mortgage Cases', to: '/os/coordinator', icon: ClipboardList, access: 'pipeline', desc: 'Case desk: who acts next on every case' },
      { label: 'Advisor logins', to: '/os/coordinator?tab=logins', icon: Users, access: 'pipeline', desc: 'Bank logins submitted by each advisor' },
      { label: 'Disbursed & payouts', to: '/os/coordinator?tab=disbursed', icon: Banknote, access: 'pipeline', desc: 'Monthly disbursals and bank DSA payouts' },
    ],
  },
  {
    key: 'sales',
    label: 'Sales & disbursal',
    items: [
      { label: 'Deal files', to: '/os/sales', icon: FileSignature, access: 'pipeline', desc: 'One file per mortgage case, with the commission split' },
      { label: 'Client mandate & KFS', to: '/os/sales?tab=mandate', icon: FileText, access: 'pipeline', desc: 'Signed mandate and key facts statement' },
      { label: 'Bank consultations', to: '/os/sales?tab=consultations', icon: CalendarCheck, access: 'pipeline', desc: 'Client meetings with bank RMs' },
      { label: 'Pre-approval offers', to: '/os/sales?tab=offers', icon: HandCoins, access: 'pipeline', desc: 'Bank pre-approvals received' },
      { label: 'Form F / Sale Contract', to: '/os/sales?tab=form_f', icon: FileCheck2, access: 'pipeline', desc: 'Signed MOU / SPA' },
      { label: 'Developer NOC', to: '/os/sales?tab=noc', icon: FileCheck2, access: 'pipeline', desc: 'SOA and developer clearance' },
      { label: 'DLD Transfer / Oqood', to: '/os/sales?tab=dld', icon: FileCheck2, access: 'pipeline', desc: 'Trustee transfer and title deed' },
      { label: 'Final Offer Letters', to: '/os/sales?tab=fol', icon: FileText, access: 'pipeline', desc: 'FOL issued and signed' },
      { label: 'Rate-reset schedules', to: '/os/sales?tab=schedules', icon: CalendarClock, access: 'pipeline', desc: 'Fixed-rate expiry and buyout watch' },
      { label: 'Manager cheques', to: '/os/sales?tab=cheques', icon: Wallet, access: 'pipeline', desc: 'Manager cheques for transfer day' },
      { label: 'Referral partners', to: '/os/sales?tab=partners', icon: Users, access: 'pipeline', desc: 'Referring agencies and their share' },
      { label: 'Withdrawals & Refunds', to: '/os/sales?tab=refunds', icon: Scale, access: 'pipeline', desc: 'Cancellations and Owner sign-off' },
    ],
  },
  {
    key: 'vault',
    label: 'Documents',
    items: [
      { label: 'Document templates', to: '/os/documents', icon: FileSignature, desc: 'Every mortgage, company, HR & compliance doc with editable letterhead & address' },
      { label: 'Client documents', to: '/os/vault', icon: FileLock2, access: 'pipeline', desc: 'Each client’s passport, Emirates ID, payslips and statements' },
      { label: 'PDF & scan tools', to: '/os/utilities?tab=ocr', icon: ScanText, desc: 'Read Emirates ID, passport or salary certificate, merge & split PDFs' },
    ],
  },
  {
    key: 'finance',
    label: 'Accounts',
    items: [
      { label: 'Tax Invoices', to: '/os/accounts', icon: Receipt, access: 'admin', desc: 'Bank and client VAT invoices' },
      { label: 'Receipts', to: '/os/accounts?tab=receipts', icon: HandCoins, access: 'admin', desc: 'Confirmed bank receipts' },
      { label: 'Commissions (50/50)', to: '/os/accounts?tab=commissions', icon: Percent, access: 'admin', desc: 'Advisor commission splits and payouts' },
      { label: 'Supplier Bills', to: '/os/accounts?tab=bills', icon: FileText, access: 'admin', desc: 'Incoming vendor bills' },
      { label: 'Payments', to: '/os/accounts?tab=payments', icon: Banknote, access: 'admin', desc: 'Outgoing company transfers' },
      { label: 'Bank Matching', to: '/os/accounts?tab=matching', icon: Scale, access: 'admin', desc: 'Statement reconciliation' },
      { label: 'Profit, Balance & VAT', to: '/os/accounts?tab=reports', icon: FileSpreadsheet, access: 'admin', desc: 'P&L, ledger and UAE VAT 201' },
      { label: 'Custom invoice', to: '/os/office?tab=invoices', icon: Receipt, access: 'admin', desc: 'UAE VAT invoice with TRN, IBAN, SWIFT, IFSC and client account details' },
      { label: 'Agent commissions', to: '/os/office?tab=agents', icon: HandCoins, access: 'admin', desc: 'Commission per agent and deal, with payment records' },
    ],
  },
  {
    key: 'compliance',
    label: 'Compliance',
    items: [
      { label: 'KYC Checks', to: '/os/compliance', icon: ShieldCheck, access: 'admin', desc: 'Client ID, PEP and source of funds' },
      { label: 'CBUAE & RERA Centre', to: '/os/compliance?tab=regulatory', icon: Gavel, access: 'admin', desc: 'CBUAE mortgage rules and RERA forms' },
      { label: 'AML & goAML Reports', to: '/os/compliance?tab=aml', icon: ShieldAlert, access: 'admin', desc: 'Sanctions screening and goAML filings' },
      { label: 'Trade Licences', to: '/os/compliance?tab=licences', icon: BadgeCheck, access: 'admin', desc: 'Company licences and statutory calendar' },
      { label: 'Advisor & partner cards', to: '/os/compliance?tab=cards', icon: Contact, access: 'admin', desc: 'Advisor and partner card renewals' },
      { label: 'Risk Cases', to: '/os/compliance?tab=risk', icon: ShieldAlert, access: 'admin', desc: 'Compliance investigations and delete bin' },
    ],
  },
  {
    key: 'website',
    label: 'Website & Social',
    items: [
      { label: 'Website studio', to: '/os/website-studio', icon: Globe, access: 'website', desc: 'Offers, bank rates and updates on betterwaymortgages.ae' },
      { label: 'Partner agents', to: '/os/partners', icon: Handshake, access: 'admin', desc: 'Approve agents who apply online and record their payouts' },
    ],
  },
  {
    key: 'team',
    label: 'Team',
    items: [
      { label: 'Staff list & HR files', to: '/os/staff', icon: ClipboardCheck, desc: 'Dedicated staff list with complete UAE HR dossiers, visas, WPS, docs & access' },
      { label: 'Roles & access', to: '/os/roles-access', icon: ShieldCheck, desc: 'Dedicated interactive checklist of roles, 40 permissions & staff access overrides' },
      { label: 'Team Directory', to: '/os/employees', icon: Contact, desc: 'Profiles, bios and role access' },
      { label: 'Team meetings', to: '/os/meetings', icon: Video, desc: 'In-house video rooms, team huddles, Google Meet and Zoom' },
      { label: 'Office check-in', to: '/os/employees?tab=qr_desk', icon: QrCode, desc: 'Reception QR code for daily attendance' },
      { label: 'Reception QR screen', to: '/os/qr-scanner', icon: ScanText, desc: 'Final QR attendance terminal & fixed reception kiosk locked to Betterway_Mortgage Wi-Fi' },
      { label: 'Digital business cards', to: '/os/digital-cards', icon: BadgeCheck, desc: 'Quiet-luxury NFC metal/cotton cards, vCards, email signatures, LinkedIn & video backdrops' },
      { label: 'Attendance Log', to: '/os/employees?tab=attendance_log', icon: Clock, desc: 'Daily check-in and check-out log' },
      { label: 'Leave Requests', to: '/os/employees?tab=leaves', icon: Plane, desc: 'Annual and sick leave approvals' },
      { label: 'Visas & Emirates IDs', to: '/os/employees?tab=visas', icon: FileText, desc: 'Visa and EID expiry tracking' },
      { label: 'Payroll (WPS)', to: '/os/employees?tab=payroll', icon: Banknote, desc: 'MOHRE WPS salary slips' },
      { label: 'Top advisors', to: '/os/employees?tab=leaderboard', icon: Trophy, desc: 'Advisors ranked by cases and disbursals' },
      { label: 'Sticky notes & alarms', to: '/os/office', icon: BellRing, desc: 'Notes on the home board, pop-up alerts and alarms with sound' },
      { label: 'Warning register', to: '/os/office?tab=warnings', icon: ShieldAlert, desc: 'Warnings issued by the Owner, with acknowledgement' },
    ],
  },
  {
    key: 'field',
    label: 'Field visits',
    items: [
      { label: 'Start a field visit', to: '/os/field-gps', icon: Navigation, desc: 'Share location at a bank, valuation or trustee; SOS button' },
      { label: 'Office check-in', to: '/os/employees?tab=qr_desk', icon: QrCode, desc: 'Reception QR code for daily attendance' },
    ],
  },
  {
    key: 'ai_lab',
    label: 'In-House AI',
    items: [{ label: 'Betterway In-House Intelligence', to: '/os/ai', icon: BookOpen, desc: 'Free local WebGPU AI, Ollama, free cloud failover & UAE credit playbook' }],
  },
  {
    key: 'tools',
    label: 'Tools',
    items: [
      { label: 'All utility tools', to: '/os/utilities', icon: Wrench, desc: 'PDF merge/split, IBAN/EID tools, AED words, QR, OCR & translator' },
      { label: 'Mortgage Academy', to: '/os/academy', icon: BookOpen, desc: 'Decks & books, client languages, 6 HD sales videos, 12 objection sims, 5 CBUAE deal labs, shared commission lab, 18 free certs, 8 modules, 68 jargons & workbook' },
      { label: '16 Niche Demo Scenarios', to: '/os/demo-scenarios', icon: Target, desc: 'Complete UAE mortgage Wins, Rescues, Bank Reverts & Loss case studies' },
      { label: 'Document Studio', to: '/os/documents', icon: FileSignature, desc: '40+ official mortgage, ops, HR & compliance templates on editable letterhead' },
      { label: 'Word editor', to: '/os/utilities?tab=word', icon: FileCode2, desc: 'Letters on letterhead, saved as Word or PDF' },
      { label: 'Document templates', to: '/os/utilities?tab=letters', icon: FileText, desc: 'Bank letters, quotes and agreements' },
      { label: 'PDF & scan tools', to: '/os/utilities?tab=ocr', icon: ScanText, desc: 'Read Emirates ID, passport or salary certificate, merge & split PDFs' },
      { label: 'Translator', to: '/os/utilities?tab=translate', icon: Languages, desc: 'Translate with UAE mortgage terms' },
      { label: 'Calculators', to: '/os/calculators', icon: Calculator, desc: 'EMI, DBR, LTV, DLD cash-to-close and buyout' },
      { label: 'UAE Tools & QR', to: '/os/utilities?tab=calc_qr', icon: QrCode, desc: 'IBAN/EID validator, AED in words, SLA dates, FX & WhatsApp QR' },
      { label: 'Search everything', to: '/os/utilities?tab=search', icon: Search, desc: 'Search Betterway OS, banks and the market' },
      { label: 'Mobile apps', to: '/os/utilities?tab=mobile', icon: Smartphone, desc: 'Install on Android or iPhone' },
      { label: 'Customise look & sections', to: '/os/utilities?tab=customise', icon: Palette, desc: 'Colours, text size and pinned shortcuts' },
    ],
  },
  {
    key: 'admin',
    label: 'Settings',
    items: [
      { label: 'Company settings', to: '/os/settings', icon: Settings, access: 'admin', desc: 'Office Wi-Fi, geofence, reception QR and website sync' },
      { label: 'Roles & access', to: '/os/roles-access', icon: ShieldCheck, access: 'admin', desc: 'Interactive 40-permission checklist for all 7 roles & individual staff' },
      { label: 'Roles & access', to: '/os/master-log/roles_permissions', icon: Settings2, access: 'admin', desc: 'Master Log role permission registry' },
      { label: 'My password', to: '/os/account', icon: Lock, desc: 'Change your sign-in password; Owners, HR and Office Admin can reset staff passwords' },
    ],
  },
];

export const APP_META: Record<string, { blurb: string; icon: LucideIcon; tone: AppTone }> = {
  cold_calling: { blurb: 'Cold calling numbers, remarks column, separate follow-ups & 1-click Lead generation', icon: PhoneCall, tone: 'oasis' },
  expenses: { blurb: 'Dedicated all-time expense sheets, petty cash cashbook, analytics & corporate PDF/CSV reports', icon: Receipt, tone: 'champ' },
  inside: { blurb: 'Team chat, client WhatsApp, calling and assigned leads in one app', icon: MessagesSquare, tone: 'oasis' },
  shabib_corner: { blurb: 'Owner command: Overview, Vault, Docs/KYC, APL, Live Rates, Deals & Accounts', icon: Crown, tone: 'champ' },
  command: { blurb: 'Who is in, cases by stage, tasks, alerts and calendar', icon: Radio, tone: 'navy' },
  dashboard: { blurb: 'Live lead statuses (Green/Red), cases by stage, disbursals & alerts', icon: LayoutDashboard, tone: 'ocean' },
  master_log: { blurb: 'Banks, developers, areas and branches; changes need Owner approval', icon: Database, tone: 'champ' },
  pipeline: { blurb: 'Every mortgage case by stage, enquiry to disbursal', icon: KanbanSquare, tone: 'oasis' },
  clients: { blurb: 'Leads with permanent Ref #, enquiries, contacts, client vault, WhatsApp & follow-ups', icon: Users, tone: 'oasis' },
  mortgage_desk: { blurb: '3-bank proposals (custom fees & VAT), custom eligibility stress-test, statements & valuations', icon: Landmark, tone: 'plum' },
  sales: { blurb: 'Deal files, mandate, pre-approval, FOL, NOC, DLD and refunds', icon: FileSignature, tone: 'champ' },
  vault: { blurb: 'Client documents and scan tools', icon: FileLock2, tone: 'navy' },
  finance: { blurb: 'Invoices, receipts, commissions, VAT and profit and loss', icon: Wallet, tone: 'oasis' },
  compliance: { blurb: 'KYC, CBUAE and RERA, AML reports, licences and cards', icon: ShieldCheck, tone: 'dune' },
  website: { blurb: 'Offers, bank rates and updates on betterwaymortgages.ae', icon: Globe, tone: 'oasis' },
  team: { blurb: 'Staff, check-in, attendance, leave, visas and payroll', icon: Contact, tone: 'ocean' },
  field: { blurb: 'Field visits with location and SOS', icon: MapPin, tone: 'champ' },
  ai_lab: { blurb: 'Underwriting cases the team learns from', icon: BookOpen, tone: 'plum' },
  tools: { blurb: 'Word editor, templates, PDF tools, translator and calculators', icon: Wrench, tone: 'plum' },
  admin: { blurb: 'Office settings, roles and access', icon: Settings2, tone: 'navy' },
};

export const QUICK_CREATE: { label: string; desc: string; to: string; icon: LucideIcon; access?: NavAccess }[] = [
  { label: 'Cold Call Entry', desc: 'Add cold calling numbers & remarks', to: '/os/cold-calling', icon: PhoneCall, access: 'pipeline' },
  { label: 'New Lead (Ref #)', desc: 'Log lead with permanent Reference #', to: '/os/crm', icon: UserPlus, access: 'pipeline' },
  { label: 'Client Case Login', desc: 'Proceed with same Ref # (Co-Borrower optional)', to: '/os/coordinator', icon: Briefcase, access: 'pipeline' },
  { label: '3-Bank Proposal', desc: 'Compare banks with custom fees & VAT', to: '/os/mortgage-desk', icon: FileSpreadsheet, access: 'pipeline' },
  { label: 'Log Expense / Report', desc: 'All-time expense sheet & petty cash', to: '/os/expenses', icon: Receipt },
  { label: 'Field Visit', desc: 'Start a bank or trustee visit', to: '/os/field-gps', icon: Navigation },
];

export function canSee(access: NavAccess | undefined, user: NavUser): boolean {
  if (!user) return false;
  const role = user.role ?? '';
  const admin = role === 'OWNER' || role === 'OFFICE_ADMIN';
  switch (access ?? 'all') {
    case 'owner':
      return Boolean(user.isOwner);
    case 'admin':
      return admin;
    case 'pipeline':
      return role !== 'HR_MANAGER' && role !== 'IT_MARKETING';
    case 'website':
      return admin || role === 'IT_MARKETING';
    default:
      return true;
  }
}

/** The section and item for a URL; an item with `?tab=` wins only on an exact match (as in SWKOS). */
export function findNav(pathname: string, search = ''): { section: NavSection; item: NavItem } | null {
  const tab = new URLSearchParams(search).get('tab');
  const full = tab ? `${pathname}?tab=${tab}` : pathname;
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const section of NAV)
    for (const item of section.items) {
      if (item.to === full) return { section, item };
      const p = item.to.split('?')[0]!;
      if (!item.to.includes('?') && (pathname === p || pathname.startsWith(p + '/')) && (!best || p.length > best.item.to.length)) best = { section, item };
    }
  return best;
}

export type LauncherApp = { key: string; label: string; blurb: string; icon: LucideIcon; tone: AppTone; items: NavItem[]; landing: string };

/** Owner/Office Admin hidden menu entries apply to other staff while staying visible to Customise UI editors to switch back on. */
export function hiddenFor(user: NavUser, hiddenNav: readonly string[] = []): Set<string> {
  return new Set(user?.role === 'OWNER' || user?.role === 'OFFICE_ADMIN' ? [] : hiddenNav);
}

export function launcherApps(
  user: NavUser,
  hiddenNav: readonly string[] = [],
  includeHidden = false,
): LauncherApp[] {
  const hidden = includeHidden ? new Set<string>() : hiddenFor(user, hiddenNav);
  const out: LauncherApp[] = [];
  for (const s of NAV) {
    if (hidden.has(`app:${s.key}`)) continue;
    const items = s.items.filter((i) => canSee(i.access, user) && !hidden.has(i.to));
    const meta = APP_META[s.key];
    if (!items.length || !meta) continue;
    out.push({ key: s.key, label: s.label, ...meta, items, landing: items[0]!.to });
  }
  return out;
}
