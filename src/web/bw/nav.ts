import {
  Activity,
  AppWindow,
  Award,
  BadgeCheck,
  Banknote,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  Compass,
  CreditCard,
  Crown,
  Database,
  FileCheck2,
  FileSignature,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  FolderLock,
  Gauge,
  Globe,
  GraduationCap,
  Headset,
  History,
  Home,
  Inbox,
  KeyRound,
  Landmark,
  Languages,
  Layers,
  LayoutGrid,
  ListChecks,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Palette,
  PhoneCall,
  PhoneForwarded,
  PieChart,
  Pin,
  QrCode,
  Receipt,
  RotateCcw,
  Route,
  Scale,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  Network,
  Video,
  Wallet,
  Webhook,
  Workflow,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import {
  BwRole,
  canAccessAdminLogic,
  canAccessClientVault,
  canAccessDocumentTemplates,
  canAccessFieldLiveMap,
  canAccessMasterLog,
  canPrintReceptionQr,
  canUseAdvisorDesk,
  isOwnerBwUser,
  resolveBwRole,
} from '@shared/bw-staff-access';
import {
  canAccessPermission,
  NAV_ITEM_PERMISSIONS,
  resolveEffectiveRbac,
  type RbacPermRequirement,
} from '@shared/rbac-matrix';
import { V1_SIDEBAR_FOLDER_ORDER, type V1SidebarFolderId } from '@shared/v1-base-lock';
import { readNavLayout, writeNavLayout, type NavLayoutConfig } from '../lib/navLayout';

export type NavCategoryId =
  | 'mortgage-workflow'
  | 'executive-comms'
  | 'money-compliance'
  | 'team-field'
  | 'website-partners'
  | 'tools-settings';

export interface NavCategoryDef {
  id: NavCategoryId;
  title: string;
  subtitle: string;
  accent: 'emerald' | 'gold' | 'navy' | 'slate';
}

export interface BwNavItem {
  id: string;
  label: string;
  shortLabel?: string;
  path: string;
  category: NavCategoryId;
  icon: LucideIcon;
  description: string;
  accent?: 'emerald' | 'gold' | 'navy' | 'amber' | 'crimson' | 'slate';
  badge?: string;
  keywords?: string[];
  ownerOnly?: boolean;
  adminOnly?: boolean;
  external?: boolean;
  requiredPermission?: RbacPermRequirement;
  canShow?: (user: { role?: string; bw_role?: string; email?: string } | null, bwRole: BwRole | null) => boolean;
}

export interface QuickCreateItem {
  id: string;
  label: string;
  subtitle: string;
  path: string;
  icon: LucideIcon;
  accent: 'emerald' | 'gold' | 'navy';
  requiredPermission?: RbacPermRequirement;
}

export const LAUNCHER_CATEGORIES: NavCategoryDef[] = [
  {
    id: 'mortgage-workflow',
    title: 'Mortgage Workflow',
    subtitle: 'Origination, CBUAE eligibility, bank logins & 12-stage closings',
    accent: 'emerald',
  },
  {
    id: 'executive-comms',
    title: 'Executive Dashboard, Owner Suite & Comms',
    subtitle: 'Sovereign oversight, co-owner approvals, voice dialer & omnichannel',
    accent: 'gold',
  },
  {
    id: 'money-compliance',
    title: 'Money, Documents & Compliance',
    subtitle: '40 Sovereign templates, commissions, VAT/PINT-AE, AML & audit ledgers',
    accent: 'navy',
  },
  {
    id: 'team-field',
    title: 'Team & Field',
    subtitle: 'Staff roster, GPS field visits, attendance QR & closing calendar',
    accent: 'emerald',
  },
  {
    id: 'website-partners',
    title: 'Website & Partners',
    subtitle: 'CMS publishing, agent referral portals, client vault & cold calling',
    accent: 'gold',
  },
  {
    id: 'tools-settings',
    title: 'Tools, AI & Settings',
    subtitle: 'Betterway AI copilot, Excel/OCR utilities, governance & UI theme',
    accent: 'slate',
  },
];

const always = () => true;

export const BW_NAV: BwNavItem[] = [
  // 1. Mortgage Workflow
  {
    id: 'home',
    label: 'All Apps',
    shortLabel: 'Launcher',
    path: '/home',
    category: 'mortgage-workflow',
    icon: LayoutGrid,
    description: 'Full Sovereign workspace launcher across all brokerage desks.',
    accent: 'navy',
    keywords: ['launcher', 'home', 'apps', 'workspace'],
  },
  {
    id: 'advisor-desk',
    label: 'Advisor Desk',
    path: '/advisor-desk',
    category: 'mortgage-workflow',
    icon: Headset,
    description: 'Daily mortgage advisor activity, outreach, pre-qual follow-ups & tasks.',
    accent: 'emerald',
    keywords: ['advisor', 'sales', 'touches', 'daily', 'followup'],
    canShow: (u) => Boolean(u && (canUseAdvisorDesk(u) || isOwnerBwUser(u))),
  },
  {
    id: 'mortgage-desk',
    label: 'Mortgage Desk',
    path: '/mortgage-desk',
    category: 'mortgage-workflow',
    icon: Landmark,
    description: 'CBUAE Eligibility, 3-Bank Proposals, Credit Card DBR Reducer & Valuations.',
    accent: 'emerald',
    badge: 'CBUAE',
    keywords: ['eligibility', 'proposal', 'dbr', 'ltv', 'eibor', 'banks', 'valuation'],
  },
  {
    id: 'coordinator',
    label: 'Case Logins',
    shortLabel: 'Coordinator',
    path: '/coordinator',
    category: 'mortgage-workflow',
    icon: ClipboardCheck,
    description: 'Role-scoped bank submission tracker, FOL dates & DLD transfer readiness.',
    accent: 'gold',
    badge: '24 Banks',
    keywords: ['coordinator', 'case logins', 'fol', 'bank portal', 'valuation'],
  },
  {
    id: 'pipeline',
    label: 'Pipeline',
    path: '/pipeline',
    category: 'mortgage-workflow',
    icon: Workflow,
    description: '12-stage live UAE mortgage origination Kanban and stage Day Log.',
    accent: 'emerald',
    keywords: ['kanban', 'stages', 'enquiry', 'disbursed', 'client care'],
  },
  {
    id: 'sales',
    label: 'Sales & Disbursal',
    path: '/sales',
    category: 'mortgage-workflow',
    icon: TrendingUp,
    description: 'Disbursed mortgage volumes, bank payout stages & fee settlement status.',
    accent: 'gold',
    keywords: ['disbursal', 'volume', 'revenue', 'closings'],
  },
  {
    id: 'calculators',
    label: 'Calculators',
    path: '/calculators',
    category: 'mortgage-workflow',
    icon: Calculator,
    description: '12 UAE mortgage calculators: EMI, DLD Fees, Refinance, Overpayment & Buyout.',
    accent: 'navy',
    badge: '12',
    keywords: ['emi', 'dld', 'ltv', 'dbr', 'refinance', 'islamic', 'murabaha'],
  },
  {
    id: 'demo',
    label: 'Demo Scenarios',
    path: '/demo',
    category: 'mortgage-workflow',
    icon: Sparkles,
    description: '16 interactive Dubai & Abu Dhabi borrower scenarios for advisor walkthroughs.',
    accent: 'gold',
    badge: '16',
    keywords: ['demo', 'profiles', 'resident', 'non-resident', 'scenarios'],
  },
  {
    id: 'academy',
    label: 'Betterway Academy',
    shortLabel: 'Academy',
    path: '/academy',
    category: 'mortgage-workflow',
    icon: GraduationCap,
    description: 'DIFC mortgage certification courses, MP4 lessons, quizzes & presentation decks.',
    accent: 'emerald',
    keywords: ['training', 'lessons', 'quiz', 'videos', 'cbuae'],
  },
  {
    id: 'deals',
    label: 'Mortgage Cases',
    path: '/e/mortgage_cases',
    category: 'mortgage-workflow',
    icon: Briefcase,
    description: 'Complete borrower case directory with stage, bank & loan telemetry.',
    accent: 'navy',
    keywords: ['deals', 'files', 'cases', 'mortgage'],
  },
  {
    id: 'leads',
    label: 'Borrower Leads',
    path: '/e/leads',
    category: 'mortgage-workflow',
    icon: UserCheck,
    description: 'Inbound pre-qualification enquiries, partner referrals & source attribution.',
    accent: 'emerald',
    keywords: ['leads', 'prospects', 'enquiries'],
  },
  {
    id: 'contacts',
    label: 'Contacts',
    path: '/e/contacts',
    category: 'mortgage-workflow',
    icon: Users,
    description: 'Borrowers, co-applicants, RMs & partner contacts across the UAE.',
    accent: 'slate',
  },
  {
    id: 'properties',
    label: 'Approved Projects',
    path: '/e/apl_projects',
    category: 'mortgage-workflow',
    icon: Building2,
    description: 'Approved UAE developments, communities & bank project lists.',
    accent: 'navy',
  },
  {
    id: 'bank-products',
    label: 'Bank Products',
    path: '/e/bank_products',
    category: 'mortgage-workflow',
    icon: Landmark,
    description: '24 UAE lender rate sheets, EIBOR spreads & Conventional/Islamic rules.',
    accent: 'gold',
  },

  // 2. Executive Dashboard, Owner Suite & Comms
  {
    id: 'owner',
    label: 'Owner Home',
    path: '/owner',
    category: 'executive-comms',
    icon: Crown,
    description: 'Co-Owners calm morning view, live approvals count & DIFC desk pulse.',
    accent: 'gold',
    ownerOnly: true,
    canShow: (u) => Boolean(u && isOwnerBwUser(u)),
  },
  {
    id: 'decisions',
    label: 'Decisions Queue',
    shortLabel: 'Decisions',
    path: '/decisions',
    category: 'executive-comms',
    icon: Scale,
    description: '2-of-2 Co-Owner quorum approvals for seals, deletions, master log & payouts.',
    accent: 'gold',
    ownerOnly: true,
    canShow: (u) => Boolean(u && isOwnerBwUser(u)),
  },
  {
    id: 'owner-suite',
    label: 'Owner Suite',
    path: '/owner-suite',
    category: 'executive-comms',
    icon: ShieldCheck,
    description: 'Privacy Fast-Track, Company Seal Registry & Closing Dossiers.',
    accent: 'gold',
    ownerOnly: true,
    canShow: (u) => Boolean(u && isOwnerBwUser(u)),
  },
  {
    id: 'dashboard',
    label: 'Executive Dashboard',
    shortLabel: 'Dashboard',
    path: '/dashboard',
    category: 'executive-comms',
    icon: Gauge,
    description: 'Live pipeline conversion, bank share, turnaround times & EIBOR ticker.',
    accent: 'navy',
  },
  {
    id: 'command',
    label: 'Command Center',
    path: '/command',
    category: 'executive-comms',
    icon: Activity,
    description: 'Real-time operational health, SLA breaches, check-ins & alerts.',
    accent: 'emerald',
  },
  {
    id: 'market',
    label: 'UAE Market Pulse',
    path: '/market',
    category: 'executive-comms',
    icon: BarChart3,
    description: 'UAE Central Bank EIBOR curve, DLD mortgage trends & lender appetites.',
    accent: 'navy',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp Desk',
    path: '/whatsapp',
    category: 'executive-comms',
    icon: MessageCircle,
    description: 'Compliant borrower & bank RM WhatsApp messaging templates and queue.',
    accent: 'emerald',
  },
  {
    id: 'email',
    label: 'Email Desk',
    path: '/email',
    category: 'executive-comms',
    icon: Mail,
    description: 'Formal lender packet transmission and corporate email correspondence.',
    accent: 'navy',
  },
  {
    id: 'chat',
    label: 'Team Chat',
    path: '/chat',
    category: 'executive-comms',
    icon: MessageSquareText,
    description: 'Internal Betterway staff channels, case rooms & real-time mentions.',
    accent: 'navy',
  },
  {
    id: 'inside',
    label: 'Betterway Inside',
    shortLabel: 'Inside',
    path: '/inside',
    category: 'executive-comms',
    icon: PhoneCall,
    description: 'Standalone full-screen WebRTC calling desk, live vault & instant callbacks.',
    accent: 'emerald',
    badge: 'Live',
  },

  // 3. Money, Documents & Compliance
  {
    id: 'studio',
    label: 'Document Studio',
    path: '/studio',
    category: 'money-compliance',
    icon: FileText,
    description: '40 Sovereign templates with View/Hide/Edit & Chromium PDF/DOCX export.',
    accent: 'gold',
    badge: '40',
    canShow: (u) => Boolean(u && canAccessDocumentTemplates(u)),
  },
  {
    id: 'documents',
    label: 'Documents',
    path: '/documents',
    category: 'money-compliance',
    icon: FolderArchive,
    description: 'Borrower Emirates ID, Passport, Salary Certificates, Title Deeds & FOL packs.',
    accent: 'navy',
  },
  {
    id: 'documents-tools',
    label: 'Bank & Property Tools',
    path: '/documents-tools',
    category: 'money-compliance',
    icon: FileCheck2,
    description: 'Liability schedules, property handover packs & valuation checklists.',
    accent: 'emerald',
  },
  {
    id: 'commissions',
    label: 'Commissions',
    path: '/commissions',
    category: 'money-compliance',
    icon: Award,
    description: 'Bank brokerage fee receivables, advisor splits & payout approvals.',
    accent: 'gold',
  },
  {
    id: 'expenses',
    label: 'Expenses & Petty Cash',
    path: '/expenses',
    category: 'money-compliance',
    icon: Wallet,
    description: 'Brokerage operating expenses, petty cash ledger & receipt tracking.',
    accent: 'navy',
  },
  {
    id: 'invoices',
    label: 'Invoices',
    path: '/e/invoices',
    category: 'money-compliance',
    icon: Receipt,
    description: 'Tax invoices, PINT-AE e-invoicing readiness & bank fee billing.',
    accent: 'emerald',
  },
  {
    id: 'payments',
    label: 'Payments',
    path: '/e/payments',
    category: 'money-compliance',
    icon: CreditCard,
    description: 'Incoming bank commission settlements & outgoing partner disbursements.',
    accent: 'navy',
  },
  {
    id: 'invoice-designer',
    label: 'Invoice Designer',
    path: '/invoice-designer',
    category: 'money-compliance',
    icon: Palette,
    description: 'Configure DIFC TRN, DET 1193921 / DUL CC5804 footer & invoice layout.',
    accent: 'gold',
  },
  {
    id: 'compliance',
    label: 'AML & Compliance',
    path: '/compliance',
    category: 'money-compliance',
    icon: ShieldAlert,
    description: 'UAE KYC, source-of-wealth screening, GoAML XML export & FTA VAT-201.',
    accent: 'amber',
  },
  {
    id: 'reports',
    label: 'Reports & MIS',
    path: '/reports',
    category: 'money-compliance',
    icon: PieChart,
    description: 'Executive MIS exports, bank volume rankings & conversion funnels.',
    accent: 'navy',
  },
  {
    id: 'master-log',
    label: 'Master Log',
    path: '/master-log',
    category: 'money-compliance',
    icon: Database,
    description: 'Immutable financial & status change ledger requiring owner verification.',
    accent: 'crimson',
    canShow: (u) => Boolean(u && canAccessMasterLog(u)),
  },
  {
    id: 'recycle-bin',
    label: 'Recycle Bin',
    path: '/recycle-bin',
    category: 'money-compliance',
    icon: Trash2,
    description: 'Soft-deleted records awaiting Co-Owner permanent purge or restoration.',
    accent: 'crimson',
    canShow: (u) => Boolean(u && (isOwnerBwUser(u) || resolveBwRole(u) === 'OPERATIONS_MANAGER')),
  },
  {
    id: 'withdrawals',
    label: 'Withdrawals',
    path: '/withdrawals',
    category: 'money-compliance',
    icon: Landmark,
    description: 'Capital & profit withdrawal requests under dual Co-Owner quorum.',
    accent: 'gold',
    canShow: (u) => Boolean(u && isOwnerBwUser(u)),
  },

  // 4. Team & Field
  {
    id: 'team',
    label: 'Team Directory',
    path: '/team',
    category: 'team-field',
    icon: Users,
    description: 'Betterway Mortgages leadership, advisors, coordinator & operations staff.',
    accent: 'navy',
  },
  {
    id: 'company-vault',
    label: 'Company & Staff Vault',
    shortLabel: 'Company Vault',
    path: '/company-vault',
    category: 'money-compliance',
    icon: FolderLock,
    description: 'Dedicated UAE corporate licence vault (DET, DUL, VAT, MOHRE) & per-employee HR documents with Expiry Radar.',
    accent: 'gold',
    badge: 'Vault',
    keywords: ['vault', 'company', 'staff', 'det', 'dul', 'passport', 'visa', 'emirates id', 'mohre', 'expiry'],
  },
  {
    id: 'field-duty',
    label: 'Field Duty',
    path: '/field-duty',
    category: 'team-field',
    icon: MapPin,
    description: 'GPS verified developer meetings, bank signing escort & trustee visits.',
    accent: 'emerald',
  },
  {
    id: 'field-live',
    label: 'Field Live Map',
    path: '/field-live',
    category: 'team-field',
    icon: Compass,
    description: 'Live Dubai & Abu Dhabi advisor check-ins and SOS telemetry.',
    accent: 'gold',
    canShow: (u) => Boolean(u && canAccessFieldLiveMap(u)),
  },
  {
    id: 'reception-qr',
    label: 'Reception QR',
    path: '/reception-qr',
    category: 'team-field',
    icon: QrCode,
    description: 'DIFC Park Avenue reception QR check-in display & staff attendance punch.',
    accent: 'emerald',
    canShow: (u) => Boolean(u && canPrintReceptionQr(u)),
  },
  {
    id: 'digital-cards',
    label: 'Digital Cards',
    path: '/digital-cards',
    category: 'team-field',
    icon: BadgeCheck,
    description: 'Official QR vCard builder for DIFC corporate business cards.',
    accent: 'gold',
  },
  {
    id: 'onboarding-kits',
    label: 'Onboarding & Brand Kits',
    shortLabel: 'Onboarding Kits',
    path: '/onboarding-kits',
    category: 'team-field',
    icon: BookOpen,
    description: 'Personalized role onboarding kits, Web & Mobile operating manuals & 7-piece personal digital asset suite.',
    accent: 'emerald',
    badge: 'Kit',
    keywords: ['onboarding', 'handbook', 'playbook', 'digital assets', 'signature', 'badge', 'guide', 'mobile guide'],
    canShow: always,
  },
  {
    id: 'warnings',
    label: 'HR & Warnings',
    path: '/warnings',
    category: 'team-field',
    icon: ShieldAlert,
    description: 'WPS payroll files, EOSB gratuity calculator & formal HR notices.',
    accent: 'amber',
  },
  {
    id: 'my-work',
    label: 'My Work & Shifts',
    path: '/my-work',
    category: 'team-field',
    icon: CheckSquare,
    description: 'Assigned action items, shift handover logs & daily desk checklists.',
    accent: 'emerald',
  },
  {
    id: 'calendar',
    label: 'Calendar',
    path: '/calendar',
    category: 'team-field',
    icon: CalendarDays,
    description: 'Valuations, bank signings, FOL expiries & DLD transfer schedules.',
    accent: 'navy',
  },

  // 5. Website & Partners
  {
    id: 'website',
    label: 'Website Studio',
    path: '/website',
    category: 'website-partners',
    icon: Globe,
    description: 'Manage betterwaymortgages.ae live rates, banners, offers & case studies.',
    accent: 'emerald',
  },
  {
    id: 'partners',
    label: 'Partner Agents',
    path: '/partners',
    category: 'website-partners',
    icon: Users,
    description: 'Real estate broker partners, referral commission splits & payouts.',
    accent: 'gold',
  },
  {
    id: 'crm-hub',
    label: 'CRM Hub',
    path: '/crm-hub',
    category: 'website-partners',
    icon: Inbox,
    description: 'Centralised intake across portal web forms, WhatsApp & partner channels.',
    accent: 'navy',
  },
  {
    id: 'crm-vault',
    label: 'Client Vault',
    path: '/crm-vault',
    category: 'website-partners',
    icon: FolderLock,
    description: 'Protected borrower directory with audited contact reveal controls.',
    accent: 'crimson',
    canShow: (u) => Boolean(u && canAccessClientVault(u)),
  },
  {
    id: 'my-deals',
    label: 'My Assigned Deals',
    path: '/my-deals',
    category: 'website-partners',
    icon: Briefcase,
    description: 'Advisor personal portfolio of active and pending borrower applications.',
    accent: 'emerald',
  },
  {
    id: 'cold-calling',
    label: 'Cold Calling Desk',
    path: '/cold-calling',
    category: 'website-partners',
    icon: PhoneCall,
    description: 'Refinance & equity release outreach queues with outcome logging.',
    accent: 'navy',
  },
  {
    id: 'portal',
    label: 'Client Portal',
    path: '/portal',
    category: 'website-partners',
    icon: KeyRound,
    description: 'Borrower self-service stage tracker and encrypted document upload portal.',
    accent: 'emerald',
  },
  {
    id: 'partner-portal',
    label: 'Partner Portal',
    path: '/partner-portal',
    category: 'website-partners',
    icon: AppWindow,
    description: 'External real estate agent referral submission & live status portal.',
    accent: 'gold',
  },

  // 6. Tools, AI & Settings
  {
    id: 'ai',
    label: 'Betterway AI',
    path: '/ai',
    category: 'tools-settings',
    icon: Sparkles,
    description: 'Sovereign UAE mortgage intelligence copilot for policy & structuring.',
    accent: 'emerald',
  },
  {
    id: 'utilities',
    label: 'Excel & OCR Hub',
    path: '/utilities',
    category: 'tools-settings',
    icon: FileSpreadsheet,
    description: 'Master Excel backup export, proposal workbooks & Emirates ID/Salary OCR.',
    accent: 'navy',
  },
  {
    id: 'word',
    label: 'Word Studio',
    path: '/word',
    category: 'tools-settings',
    icon: BookOpen,
    description: 'Rich corporate memo & bank justification letter editor with PDF export.',
    accent: 'navy',
  },
  {
    id: 'translator',
    label: 'Arabic Translator',
    path: '/translator',
    category: 'tools-settings',
    icon: Languages,
    description: 'English ↔ Arabic UAE mortgage & DLD terminology translator.',
    accent: 'emerald',
  },
  {
    id: 'search',
    label: 'Unified Search',
    path: '/search',
    category: 'tools-settings',
    icon: Search,
    description: 'Instant cross-system search across borrowers, deals, banks & docs.',
    accent: 'navy',
  },
  {
    id: 'automations',
    label: 'Automations',
    path: '/automations',
    category: 'tools-settings',
    icon: Workflow,
    description: 'SLA alerts, FOL expiry triggers & automated workflow run history.',
    accent: 'gold',
  },
  {
    id: 'lists',
    label: 'Custom Lists',
    path: '/lists',
    category: 'tools-settings',
    icon: ListChecks,
    description: 'Ad-hoc brokerage spreadsheets and custom CSV datasets.',
    accent: 'slate',
  },
  {
    id: 'sections',
    label: 'Page Sections',
    path: '/sections',
    category: 'tools-settings',
    icon: Layers,
    description: 'Manage custom visibility sections and executive briefing blocks.',
    accent: 'slate',
  },
  {
    id: 'customise-ui',
    label: 'Customise UI',
    path: '/customise-ui',
    category: 'tools-settings',
    icon: Palette,
    description: 'Alabaster Light / Midnight Navy Dark theme, RTL Arabic & layout pins.',
    accent: 'gold',
  },
  {
    id: 'mobile-apps',
    label: 'Mobile & Inside Apps',
    path: '/mobile-apps',
    category: 'tools-settings',
    icon: Smartphone,
    description: 'Latest-only Betterway OS & Betterway Inside 3D APK deployments & iOS PWA install.',
    accent: 'emerald',
  },
  {
    id: 'social-media',
    label: 'Social Media Hub',
    shortLabel: 'Social Media',
    path: '/social-media',
    category: 'website-partners',
    icon: Share2,
    description: 'Multi-platform post packs, staff video/reel submissions & team compliance matrix.',
    accent: 'gold',
    badge: '7 Apps',
    keywords: ['social', 'instagram', 'linkedin', 'tiktok', 'youtube', 'reels', 'marketing', 'posts'],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    path: '/integrations',
    category: 'tools-settings',
    icon: Webhook,
    description: 'Cloud PBX, WhatsApp Business API, Bank Mail IMAP & SMTP configuration.',
    accent: 'navy',
  },
  {
    id: 'admin-users',
    label: 'Users & Roles',
    path: '/admin/users',
    category: 'tools-settings',
    icon: Lock,
    description: 'Staff accounts, 7 Betterway RBAC tiers & TOTP security enforcement.',
    accent: 'crimson',
    adminOnly: true,
    canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
  },
  {
    id: 'admin-settings',
    label: 'System Settings',
    path: '/admin/settings',
    category: 'tools-settings',
    icon: Settings,
    description: 'Corporate governance settings, EIBOR fallback & DIFC portal defaults.',
    accent: 'slate',
    adminOnly: true,
    canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
  },
  {
    id: 'admin-audit',
    label: 'Audit Trail',
    path: '/admin/audit',
    category: 'tools-settings',
    icon: ShieldCheck,
    description: 'Tamper-evident login, approval, print & data export audit log.',
    accent: 'amber',
    adminOnly: true,
    canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
  },
  {
    id: 'admin-backup',
    label: 'Backup & Vault',
    path: '/admin/backup',
    category: 'tools-settings',
    icon: Database,
    description: 'Database snapshots, encrypted archives & integrity verification.',
    accent: 'navy',
    adminOnly: true,
    canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
  },
  {
    id: 'profile',
    label: 'My Profile',
    path: '/profile',
    category: 'tools-settings',
    icon: Wrench,
    description: 'Two-factor authenticator setup, active device sessions & password.',
    accent: 'slate',
    canShow: always,
  },
];

export const QUICK_CREATE: QuickCreateItem[] = [
  {
    id: 'qc-eligibility',
    label: 'CBUAE Eligibility Check',
    subtitle: 'Instant LTV & 50% DBR sizing',
    path: '/mortgage-desk',
    icon: Landmark,
    accent: 'emerald',
  },
  {
    id: 'qc-lead',
    label: 'New Borrower Lead',
    subtitle: 'Log mortgage enquiry',
    path: '/e/leads/new',
    icon: UserCheck,
    accent: 'navy',
  },
  {
    id: 'qc-deal',
    label: 'New Mortgage Case',
    subtitle: 'Open originating file',
    path: '/e/mortgage_cases/new',
    icon: Briefcase,
    accent: 'gold',
  },
  {
    id: 'qc-case-login',
    label: 'New Case Login',
    subtitle: 'Submit to 1 of 24 UAE banks',
    path: '/coordinator',
    icon: ClipboardCheck,
    accent: 'emerald',
  },
  {
    id: 'qc-studio',
    label: 'Generate Document',
    subtitle: '40 Sovereign templates',
    path: '/studio',
    icon: FileText,
    accent: 'gold',
  },
];

export const APP_META: Record<string, { title: string; subtitle: string }> = Object.fromEntries(
  BW_NAV.map((item) => [item.id, { title: item.label, subtitle: item.description }]),
);

export function canAccessNavItem(
  item: Pick<BwNavItem, 'id' | 'ownerOnly' | 'requiredPermission' | 'canShow'>,
  user: { role?: string; bw_role?: string; email?: string } | null,
  rbacPermissions?: Record<string, boolean> | null,
): boolean {
  if (!user) return false;
  const owner = isOwnerBwUser(user);
  // Owner Home vs Advisor Home toggle in Pinned sidebar
  if (item.id === 'sb-pin-home') return !owner;
  if (item.ownerOnly) return owner;
  if (owner) return true;

  const reqPerm = item.requiredPermission ?? NAV_ITEM_PERMISSIONS[item.id];
  if (reqPerm) {
    const effective =
      rbacPermissions && Object.keys(rbacPermissions).length > 0
        ? rbacPermissions
        : resolveEffectiveRbac(resolveBwRole(user));
    return canAccessPermission(effective, reqPerm, false);
  }
  if (item.canShow) {
    return item.canShow(user, resolveBwRole(user));
  }
  return true;
}

export function getVisibleNavItems(
  user: { role?: string; bw_role?: string; email?: string } | null,
  rbacPermissions?: Record<string, boolean> | null,
): BwNavItem[] {
  return BW_NAV.filter((item) => canAccessNavItem(item, user, rbacPermissions));
}

export function getQuickCreateItems(
  user: { role?: string; bw_role?: string; email?: string } | null,
  rbacPermissions?: Record<string, boolean> | null,
): QuickCreateItem[] {
  return QUICK_CREATE.filter((q) => {
    if (!user) return false;
    const owner = isOwnerBwUser(user);
    if (owner) return true;
    const reqPerm = q.requiredPermission ?? NAV_ITEM_PERMISSIONS[q.id];
    if (!reqPerm) return true;
    const effective =
      rbacPermissions && Object.keys(rbacPermissions).length > 0
        ? rbacPermissions
        : resolveEffectiveRbac(resolveBwRole(user));
    return canAccessPermission(effective, reqPerm, false);
  });
}

export function launcherApps(
  user: { role?: string; bw_role?: string; email?: string } | null,
  includeHidden = false,
  rbacPermissions?: Record<string, boolean> | null,
): Array<NavCategoryDef & { items: BwNavItem[] }> {
  const layout = readNavLayout();
  const visible = BW_NAV.filter((item) => {
    if (!canAccessNavItem(item, user, rbacPermissions)) return false;
    if (!includeHidden && layout.hiddenIds.includes(item.id)) return false;
    return true;
  });

  return LAUNCHER_CATEGORIES.map((cat) => ({
    ...cat,
    items: visible.filter((i) => i.category === cat.id),
  })).filter((cat) => cat.items.length > 0);
}

export const getLauncherCategories = launcherApps;

export type SidebarFolderId = V1SidebarFolderId;

export interface SidebarFolderSection {
  id: SidebarFolderId;
  title: string;
  icon: LucideIcon;
  defaultOpen?: boolean;
  items: BwNavItem[];
}

function makeSidebarItem(
  id: string,
  label: string,
  path: string,
  icon: LucideIcon,
  category: NavCategoryId,
  opts?: Partial<Pick<BwNavItem, 'shortLabel' | 'description' | 'badge' | 'accent' | 'ownerOnly' | 'adminOnly' | 'canShow'>>,
): BwNavItem {
  return {
    id,
    label,
    path,
    category,
    icon,
    description: opts?.description || label,
    ...opts,
  };
}

const SIDEBAR_FOLDER_DEFS: ReadonlyArray<{
  id: SidebarFolderId;
  title: string;
  icon: LucideIcon;
  defaultOpen?: boolean;
  items: BwNavItem[];
}> = [
  {
    id: 'pinned',
    title: 'Pinned',
    icon: Pin,
    defaultOpen: true,
    items: [
      makeSidebarItem('sb-pin-owner', 'Owner Home', '/owner', Crown, 'executive-comms', {
        ownerOnly: true,
        accent: 'gold',
        canShow: (u) => Boolean(u && isOwnerBwUser(u)),
      }),
      makeSidebarItem('sb-pin-home', 'Home', '/home', Home, 'mortgage-workflow', {
        accent: 'navy',
        canShow: (u) => Boolean(!u || !isOwnerBwUser(u)),
      }),
      makeSidebarItem('sb-pin-my-team', 'My Team', '/my-team', Users, 'team-field', {
        shortLabel: 'Team',
        description: 'Your team by position: who is in, today\'s plan and work, and team updates.',
        accent: 'emerald',
        canShow: always,
      }),
      makeSidebarItem('sb-pin-cold-calling', 'Cold Calling', '/cold-calling', PhoneCall, 'website-partners', {
        accent: 'navy',
      }),
      makeSidebarItem('sb-pin-mortgage-desk', 'Mortgage Desk', '/mortgage-desk', Landmark, 'mortgage-workflow', {
        badge: 'CBUAE',
        accent: 'emerald',
      }),
      makeSidebarItem('sb-pin-deals-board', '12-Step Deals Board', '/pipeline', Workflow, 'mortgage-workflow', {
        accent: 'emerald',
      }),
      makeSidebarItem('sb-pin-case-logins', 'Case Logins', '/coordinator', ClipboardCheck, 'mortgage-workflow', {
        badge: '24 Banks',
        accent: 'gold',
      }),
      makeSidebarItem('sb-pin-inside', 'Betterway Inside', '/inside', PhoneCall, 'executive-comms', {
        badge: 'Live',
        accent: 'emerald',
      }),
    ],
  },
  {
    id: 'crm_leads',
    title: 'CRM & Leads',
    icon: Users,
    items: [
      makeSidebarItem('sb-crm-cold-calling', 'Cold Calling', '/cold-calling', PhoneCall, 'website-partners'),
      makeSidebarItem('sb-crm-followups', 'Follow-Ups', '/cold-calling/followups', PhoneForwarded, 'website-partners'),
      makeSidebarItem('sb-crm-ledger', 'CRM & Ref # Ledger', '/crm', Inbox, 'website-partners', { badge: 'BW-REF' }),
      makeSidebarItem('sb-crm-leads', 'Leads', '/e/leads', UserCheck, 'mortgage-workflow'),
      makeSidebarItem('sb-crm-contacts', 'Contacts', '/e/contacts', Users, 'mortgage-workflow'),
      makeSidebarItem('sb-crm-client-vault', 'Client Vault', '/client-vault', FolderLock, 'website-partners', {
        canShow: (u) => Boolean(u && canAccessClientVault(u)),
      }),
      makeSidebarItem('sb-crm-my-deals', 'My Assigned Deals', '/my-deals', Briefcase, 'website-partners'),
      makeSidebarItem('sb-crm-whatsapp', 'WhatsApp', '/whatsapp', MessageCircle, 'executive-comms'),
      makeSidebarItem('sb-crm-email', 'Email', '/email', Mail, 'executive-comms'),
      makeSidebarItem('sb-crm-opportunities', 'Opportunities', '/e/opportunities', Target, 'website-partners'),
      makeSidebarItem('sb-crm-lead-routing', 'Lead Routing', '/e/lead_routing_rules', Route, 'website-partners'),
    ],
  },
  {
    id: 'mortgage_workflow',
    title: 'Mortgage Workflow',
    icon: Landmark,
    items: [
      makeSidebarItem('sb-mw-advisor-desk', 'Advisor Desk', '/advisor-desk', Headset, 'mortgage-workflow', {
        canShow: (u) => Boolean(u && (canUseAdvisorDesk(u) || isOwnerBwUser(u))),
      }),
      makeSidebarItem('sb-mw-pipeline', '12-Step Deals Board', '/pipeline', Workflow, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-mortgage-desk', 'Mortgage Desk', '/mortgage-desk', Landmark, 'mortgage-workflow', { badge: 'CBUAE' }),
      makeSidebarItem('sb-mw-case-logins', 'Case Logins', '/coordinator', ClipboardCheck, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-mandate-kfs', 'Mandate & KFS', '/e/client_mandates', FileSignature, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-consultations', 'Consultations', '/e/bank_consultations', CalendarDays, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-pre-approvals', 'Pre-Approvals', '/e/mortgage_proposals', FileSpreadsheet, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-form-f', 'Form F', '/e/contracts', FileText, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-valuations', 'Valuations', '/e/case_valuations', Scale, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-noc', 'NOC', '/e/developer_nocs', FileCheck2, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-dld-transfer', 'DLD Transfer', '/e/dld_mortgage_filings', ShieldCheck, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-fol', 'FOL', '/e/fol_records', BadgeCheck, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-rate-reset', 'Rate-Reset', '/e/rate_reset_schedules', TrendingUp, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-manager-cheques', 'Manager Cheques', '/e/manager_cheques', Banknote, 'mortgage-workflow'),
      makeSidebarItem('sb-mw-partners', 'Partners', '/partners', Users, 'website-partners'),
      makeSidebarItem('sb-mw-refunds', 'Refunds', '/e/deal_withdrawals', RotateCcw, 'mortgage-workflow'),
    ],
  },
  {
    id: 'operations_owner',
    title: 'Operations & Owner',
    icon: Crown,
    items: [
      makeSidebarItem('sb-op-owner', 'Owner Home', '/owner', Crown, 'executive-comms', {
        ownerOnly: true,
        canShow: (u) => Boolean(u && isOwnerBwUser(u)),
      }),
      makeSidebarItem('sb-op-decisions', 'Decisions', '/decisions', Scale, 'executive-comms', {
        ownerOnly: true,
        canShow: (u) => Boolean(u && isOwnerBwUser(u)),
      }),
      makeSidebarItem('sb-op-owner-suite', 'Owner Suite', '/owner-suite', ShieldCheck, 'executive-comms', {
        ownerOnly: true,
        canShow: (u) => Boolean(u && isOwnerBwUser(u)),
      }),
      makeSidebarItem('sb-op-dashboard', 'Dashboard', '/dashboard', Gauge, 'executive-comms'),
      makeSidebarItem('sb-op-team-today', 'Team Today', '/command', Activity, 'executive-comms'),
      makeSidebarItem('sb-op-delete-requests', 'Delete Requests', '/recycle-bin', Trash2, 'money-compliance', {
        canShow: (u) => Boolean(u && (isOwnerBwUser(u) || resolveBwRole(u) === 'OPERATIONS_MANAGER')),
      }),
      makeSidebarItem('sb-op-calendar', 'Calendar', '/calendar', CalendarDays, 'team-field'),
      makeSidebarItem('sb-op-inside', 'Betterway Inside', '/inside', PhoneCall, 'executive-comms', { badge: 'Live' }),
      makeSidebarItem('sb-op-work-automations', 'Betterway Work & Automations', '/automations', Workflow, 'tools-settings'),
      makeSidebarItem('sb-op-team-hr', 'Team & HR 360°', '/team', Users, 'team-field'),
      makeSidebarItem('sb-op-positions', 'Positions & Teams', '/e/positions', Network, 'team-field'),
      makeSidebarItem('sb-op-company-vault', 'Company & Staff Vault', '/company-vault', FolderLock, 'money-compliance', { badge: 'Vault' }),
      makeSidebarItem('sb-op-onboarding-kits', 'Onboarding & Brand Kits', '/onboarding-kits', BookOpen, 'team-field', {
        badge: 'Kit',
        accent: 'emerald',
        canShow: always,
      }),
      makeSidebarItem('sb-op-reception-qr', 'Reception QR & Poster', '/reception-qr', QrCode, 'team-field', {
        canShow: (u) => Boolean(u && canPrintReceptionQr(u)),
      }),
      makeSidebarItem('sb-op-digital-cards', 'Digital Business Cards', '/digital-cards', BadgeCheck, 'team-field'),
      makeSidebarItem('sb-op-meetings', 'Team Meetings', '/meetings', Video, 'team-field'),
      makeSidebarItem('sb-op-social-media', 'Social Media Hub', '/social-media', Share2, 'website-partners', { badge: '7 Apps' }),
      makeSidebarItem('sb-op-field-visits', 'Field Visits GPS', '/field-duty', MapPin, 'team-field'),
      makeSidebarItem('sb-op-website-studio', 'Website Studio', '/website-studio', Globe, 'website-partners'),
      makeSidebarItem('sb-op-partner-agents', 'Partner Agents', '/partner-agents', Users, 'website-partners'),
      makeSidebarItem('sb-op-company-records', 'Company Records', '/e/corporate_governance_items', Building2, 'money-compliance'),
    ],
  },
  {
    id: 'accounts_compliance',
    title: 'Accounts & Compliance',
    icon: Wallet,
    items: [
      makeSidebarItem('sb-ac-expenses', 'Expenses & Petty Cash', '/expenses', Wallet, 'money-compliance'),
      makeSidebarItem('sb-ac-invoices', 'Tax Invoices & PINT AE', '/e/invoices', Receipt, 'money-compliance'),
      makeSidebarItem('sb-ac-invoice-studio', 'Bilingual Invoice Studio', '/invoice-designer', Palette, 'money-compliance'),
      makeSidebarItem('sb-ac-receipts', 'Receipts', '/e/receipts', FileCheck2, 'money-compliance'),
      makeSidebarItem('sb-ac-commissions', '50/50 Commissions', '/commissions', Award, 'money-compliance'),
      makeSidebarItem('sb-ac-bills', 'Bills', '/e/bills', FileText, 'money-compliance'),
      makeSidebarItem('sb-ac-payments', 'Payments', '/e/payments', CreditCard, 'money-compliance'),
      makeSidebarItem('sb-ac-bank-matching', 'Bank Matching', '/finance/bank-import', Landmark, 'money-compliance'),
      makeSidebarItem('sb-ac-pnl-vat', 'P&L & UAE VAT 201', '/finance/year-end', PieChart, 'money-compliance'),
      makeSidebarItem('sb-ac-doc-studio', 'Document Studio', '/studio', FileText, 'money-compliance', {
        badge: '40',
        canShow: (u) => Boolean(u && canAccessDocumentTemplates(u)),
      }),
      makeSidebarItem('sb-ac-files-esign', 'All Files & E-Signatures', '/documents', FolderArchive, 'money-compliance'),
      makeSidebarItem('sb-ac-kyc-aml', 'KYC / AML / CBUAE Compliance', '/compliance', ShieldAlert, 'money-compliance'),
    ],
  },
  {
    id: 'tools_settings',
    title: 'Tools & Settings',
    icon: Settings,
    items: [
      makeSidebarItem('sb-ts-onboarding-kits', 'Onboarding & Brand Kits', '/onboarding-kits', BookOpen, 'tools-settings', {
        badge: 'Kit',
        accent: 'emerald',
        canShow: always,
      }),
      makeSidebarItem('sb-ts-utilities', 'Utility Tools', '/utilities', FileSpreadsheet, 'tools-settings'),
      makeSidebarItem('sb-ts-calculators', '12 Mortgage Calculators', '/calculators', Calculator, 'mortgage-workflow', { badge: '12' }),
      makeSidebarItem('sb-ts-academy', 'Mortgage Academy', '/academy', GraduationCap, 'mortgage-workflow'),
      makeSidebarItem('sb-ts-demo', '16 Niche Demo Scenarios', '/demo-scenarios', Sparkles, 'mortgage-workflow', { badge: '16' }),
      makeSidebarItem('sb-ts-word', 'Word Studio', '/word-studio', BookOpen, 'tools-settings'),
      makeSidebarItem('sb-ts-pdf-ocr', 'PDF / Image / OCR Tools', '/document-tools', FileCheck2, 'money-compliance'),
      makeSidebarItem('sb-ts-bank-forms', 'Bank Forms & PDF Editor', '/bank-forms', FileCheck2, 'money-compliance'),
      makeSidebarItem('sb-ts-translator', 'Translator', '/translator', Languages, 'tools-settings'),
      makeSidebarItem('sb-ts-search', 'Unified Search', '/search', Search, 'tools-settings'),
      makeSidebarItem('sb-ts-ai', 'In-House AI', '/ai', Sparkles, 'tools-settings'),
      makeSidebarItem('sb-ts-mobile', 'Mobile Apps', '/mobile-apps', Smartphone, 'tools-settings'),
      makeSidebarItem('sb-ts-customise', 'Customise UI', '/customise-ui', Palette, 'tools-settings'),
      makeSidebarItem('sb-ts-lists', 'Custom Lists', '/lists', ListChecks, 'tools-settings'),
      makeSidebarItem('sb-ts-company-settings', 'Company Settings', '/admin/settings', Settings, 'tools-settings', {
        adminOnly: true,
        canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
      }),
      makeSidebarItem('sb-ts-roles', '40-Permission Roles & Access', '/admin/roles', Lock, 'tools-settings', {
        adminOnly: true,
        canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
      }),
      makeSidebarItem('sb-ts-integrations', 'Integrations', '/integrations', Webhook, 'tools-settings'),
      makeSidebarItem('sb-ts-backups', 'Backups & 17-Sheet Excel', '/admin/backup', Database, 'tools-settings', {
        adminOnly: true,
        canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
      }),
      makeSidebarItem('sb-ts-audit', 'Change History', '/admin/audit', History, 'tools-settings', {
        adminOnly: true,
        canShow: (u) => Boolean(u && (canAccessAdminLogic(u) || isOwnerBwUser(u))),
      }),
      makeSidebarItem('sb-ts-sections', 'Sections & Menu', '/sections', Layers, 'tools-settings'),
    ],
  },
];

export const SIDEBAR_FOLDERS: readonly SidebarFolderSection[] = V1_SIDEBAR_FOLDER_ORDER.map(
  (folderId) => SIDEBAR_FOLDER_DEFS.find((f) => f.id === folderId)!,
);

const ALL_SIDEBAR_ITEMS: BwNavItem[] = SIDEBAR_FOLDERS.flatMap((f) => f.items);

export function navSections(
  user: { role?: string; bw_role?: string; email?: string } | null,
  rbacPermissions?: Record<string, boolean> | null,
): SidebarFolderSection[] {
  const layout = readNavLayout();
  return SIDEBAR_FOLDERS.map((folder) => {
    const items = folder.items.filter((item) => {
      if (!canAccessNavItem(item, user, rbacPermissions)) return false;
      if (layout.hiddenIds.includes(item.id)) return false;
      return true;
    });
    return {
      ...folder,
      items,
    };
  }).filter((folder) => folder.items.length > 0);
}

export const getSidebarFolders = navSections;

export function getPinnedItems(
  user: { role?: string; bw_role?: string; email?: string } | null,
  rbacPermissions?: Record<string, boolean> | null,
): BwNavItem[] {
  const pinnedFolder = navSections(user, rbacPermissions).find((f) => f.id === 'pinned');
  return pinnedFolder?.items ?? [];
}

/**
 * Pure preview helper for the Owner RBAC Governance UI — computes the exact visible sidebar
 * folders & desk labels a given role + effective RBAC map will see.
 */
export function previewSidebarFoldersForRbac(
  role: BwRole,
  effectiveRbac: Record<string, boolean>,
): Array<{ id: SidebarFolderId; title: string; items: Array<{ id: string; label: string; path: string }> }> {
  const isOwner = role === 'OWNER';
  return SIDEBAR_FOLDERS.map((folder) => {
    const items = folder.items
      .filter((item) => {
        if (item.id === 'sb-pin-home') return !isOwner;
        if (item.ownerOnly) return isOwner;
        if (isOwner) return true;
        const reqPerm = item.requiredPermission ?? NAV_ITEM_PERMISSIONS[item.id];
        return canAccessPermission(effectiveRbac, reqPerm, false);
      })
      .map((i) => ({ id: i.id, label: i.label, path: i.path }));
    return { id: folder.id, title: folder.title, items };
  }).filter((f) => f.items.length > 0);
}

export function findActiveSidebarFolder(
  pathname: string,
  sections: readonly SidebarFolderSection[],
): SidebarFolderId | null {
  if (!pathname) return null;
  const clean = pathname.split('?')[0];
  // Prefer non-pinned operational folders first so the relevant domain folder auto-expands
  const nonPinned = sections.filter((s) => s.id !== 'pinned');
  for (const folder of nonPinned) {
    if (
      folder.items.some(
        (item) => clean === item.path || (item.path !== '/home' && clean.startsWith(`${item.path}/`)),
      )
    ) {
      return folder.id;
    }
  }
  const pinned = sections.find((s) => s.id === 'pinned');
  if (
    pinned &&
    pinned.items.some((item) => clean === item.path || (item.path !== '/home' && clean.startsWith(`${item.path}/`)))
  ) {
    return 'pinned';
  }
  return null;
}

export function findNav(pathname: string): BwNavItem | undefined {
  if (!pathname) return undefined;
  const clean = pathname.split('?')[0];
  const pool = [...ALL_SIDEBAR_ITEMS, ...BW_NAV];
  const exact = pool.find((item) => item.path === clean);
  if (exact) return exact;
  return [...pool]
    .sort((a, b) => b.path.length - a.path.length)
    .find((item) => item.path !== '/home' && (clean === item.path || clean.startsWith(`${item.path}/`)));
}

export function setNavLayout(next: NavLayoutConfig): void {
  writeNavLayout(next);
}
