import {
  Activity,
  Award,
  BadgeCheck,
  Banknote,
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardPen,
  Crown,
  Database,
  FileCheck2,
  FilePen,
  FileSearch,
  FileSignature,
  FileText,
  FolderArchive,
  FolderLock,
  Gauge,
  Globe,
  GraduationCap,
  Handshake,
  Headset,
  History,
  Home,
  Inbox,
  Landmark,
  ListChecks,
  Lock,
  MapPin,
  MessagesSquare,
  Network,
  Palette,
  PhoneCall,
  PieChart,
  QrCode,
  Receipt,
  RotateCcw,
  Scale,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Table2,
  Sun,
  Trash2,
  TrendingUp,
  type LucideIcon,
  UserCheck,
  UserCog,
  Users,
  UserPlus,
  UsersRound,
  Video,
  Wallet,
  Webhook,
  Workflow,
  Wrench,
} from 'lucide-react';
import { BwRole, isOwnerBwUser, resolveBwRole } from '@shared/bw-staff-access';
import {
  canAccessPermission,
  canOpenEntityPath,
  NAV_ITEM_PERMISSIONS,
  resolveEffectiveRbac,
  type RbacPermRequirement,
} from '@shared/rbac-matrix';
import {
  SIDEBAR_CATALOG,
  type SidebarCatalogItem,
  type SidebarFolderId as CatalogFolderId,
} from '@shared/sidebar-catalog';
import { readNavLayout } from '../lib/navLayout';

type NavUser = { role?: string; bw_role?: string; email?: string } | null;
/** Record types this person can open (`useMeta().openEntities`); undefined until known. */
type OpenEntities = ReadonlySet<string>;
type Accent = 'emerald' | 'gold' | 'navy' | 'slate';

export type SidebarFolderId = CatalogFolderId;

export interface BwNavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  description: string;
  /** Pipeline stage(s) on the 12-stage board, shown as the item's badge. */
  step?: string;
  badge?: string;
  accent?: Accent;
  keywords?: string[];
  ownerOnly?: boolean;
  nonOwnerOnly?: boolean;
  requiredPermission?: RbacPermRequirement;
}

export interface SidebarFolderSection {
  id: SidebarFolderId;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  accent: Accent;
  items: BwNavItem[];
}

export interface QuickCreateItem {
  id: string;
  label: string;
  subtitle: string;
  path: string;
  icon: LucideIcon;
  requiredPermission?: RbacPermRequirement;
}

const FOLDER_LOOK: Record<SidebarFolderId, { icon: LucideIcon; accent: Accent }> = {
  my_day: { icon: Sun, accent: 'gold' },
  pipeline: { icon: Workflow, accent: 'emerald' },
  operations: { icon: Building2, accent: 'navy' },
  hr: { icon: Users, accent: 'emerald' },
  accounts: { icon: Wallet, accent: 'gold' },
  tools: { icon: Wrench, accent: 'navy' },
  settings: { icon: Settings, accent: 'slate' },
};

const ITEM_ICONS: Record<string, LucideIcon> = {
  // My Day
  'sb-pin-owner': Crown,
  'sb-pin-home': Home,
  'sb-pin-check-in': UserCheck,
  'sb-mw-advisor-desk': Headset,
  'sb-pin-my-work': ListChecks,
  'sb-pin-daily-work': ClipboardPen,
  'sb-pin-my-team': Users,
  'sb-pin-my-expenses': Wallet,
  // Leads & Cases
  'sb-mw-pipeline': Workflow,
  'sb-mw-case-groups': MessagesSquare,
  'sb-crm-cold-calling': PhoneCall,
  'sb-crm-calling-lists': ListChecks,
  'sb-crm-ledger': Inbox,
  'sb-crm-enquiries': MessagesSquare,
  'sb-crm-assign-work': UserPlus,
  'sb-crm-team-leads': UsersRound,
  'sb-mw-consultations': CalendarDays,
  'sb-mw-mortgage-desk': Landmark,
  'sb-mw-mandate-kfs': FileSignature,
  'sb-crm-client-vault': FolderLock,
  'sb-mw-statement-check': FileSearch,
  'sb-ts-bank-forms': FilePen,
  'sb-mw-case-logins': ClipboardCheck,
  'sb-mw-valuations': Scale,
  'sb-mw-fol': BadgeCheck,
  'sb-mw-noc': FileCheck2,
  'sb-mw-manager-cheques': Banknote,
  'sb-mw-dld-transfer': ShieldCheck,
  'sb-ac-commissions': Award,
  'sb-mw-rate-reset': TrendingUp,
  'sb-mw-refunds': RotateCcw,
  // Company Operations
  'sb-op-decisions': Scale,
  'sb-op-owner-suite': ShieldCheck,
  'sb-op-dashboard': Gauge,
  'sb-op-reports': BarChart3,
  'sb-op-calendar': CalendarDays,
  'sb-op-inside': PhoneCall,
  'sb-op-meetings': Video,
  'sb-op-work-automations': Activity,
  'sb-op-partner-agents': Handshake,
  'sb-op-website-studio': Globe,
  'sb-op-social-media': Share2,
  'sb-op-agreements': FileSignature,
  'sb-op-company-records': Building2,
  'sb-op-delete-requests': Trash2,
  // HR & Team
  'sb-op-team-hr': Users,
  'sb-hr-desk': CalendarDays,
  'sb-op-positions': Network,
  'sb-hr-attendance-sheet': CalendarCheck,
  'sb-hr-check-ins': ShieldCheck,
  'sb-hr-pay-salaries': Banknote,
  'sb-op-reception-qr': QrCode,
  'sb-op-field-visits': MapPin,
  'sb-hr-warnings': ShieldAlert,
  'sb-op-company-vault': FolderLock,
  'sb-op-onboarding-kits': BookOpen,
  'sb-op-digital-cards': BadgeCheck,
  'sb-ts-academy': GraduationCap,
  // Accounts & Compliance
  'sb-ac-invoices': Receipt,
  'sb-ac-invoice-studio': Palette,
  'sb-ac-receipts': FileCheck2,
  'sb-ac-payments': Banknote,
  'sb-ac-bills': FileText,
  'sb-ac-expenses': Wallet,
  'sb-ac-bank-matching': Landmark,
  'sb-ac-pnl-vat': PieChart,
  'sb-ac-withdrawals': Landmark,
  'sb-ac-kyc-aml': ShieldAlert,
  // Tools
  'sb-ac-doc-studio': FileText,
  'sb-ts-word': BookOpen,
  'sb-ts-pdf-ocr': FileCheck2,
  'sb-ac-files-esign': FolderArchive,
  'sb-ts-calculators': Calculator,
  'sb-ts-amortization': Table2,
  'sb-ts-ai': Sparkles,
  'sb-ts-lists': ListChecks,
  'sb-ts-mobile': Smartphone,
  // Settings
  'sb-ts-company-settings': Settings,
  'sb-ts-staff-accounts': UserCog,
  'sb-ts-roles': Lock,
  'sb-ts-integrations': Webhook,
  'sb-ts-customise': Palette,
  'sb-ts-backups': Database,
  'sb-ts-audit': History,
};

function toNavItem(item: SidebarCatalogItem): BwNavItem {
  return {
    id: item.id,
    label: item.label,
    path: item.path,
    icon: ITEM_ICONS[item.id] ?? Briefcase,
    description: item.description,
    step: item.step,
    badge: item.step,
    keywords: item.keywords ? [...item.keywords] : undefined,
    ownerOnly: item.ownerOnly,
    nonOwnerOnly: item.nonOwnerOnly,
  };
}

/** The sidebar folders in working order; every desk appears once. */
export const SIDEBAR_FOLDERS: readonly SidebarFolderSection[] = SIDEBAR_CATALOG.map((folder) => ({
  id: folder.id,
  title: folder.title,
  subtitle: folder.subtitle,
  icon: FOLDER_LOOK[folder.id].icon,
  accent: FOLDER_LOOK[folder.id].accent,
  items: folder.items.map(toNavItem),
}));

/** Every desk once, in sidebar order (used by Ctrl+K search and the launcher). */
export const BW_NAV: readonly BwNavItem[] = SIDEBAR_FOLDERS.flatMap((f) => f.items);

/** Top-bar "New" menu: forms that create a record, not links to desks already in the sidebar. */
export const QUICK_CREATE: QuickCreateItem[] = [
  {
    id: 'qc-lead',
    label: 'New Lead',
    subtitle: 'Log a mortgage enquiry',
    path: '/e/leads/new',
    icon: UserCheck,
  },
  {
    id: 'qc-deal',
    label: 'New Mortgage Case',
    subtitle: 'Open a case file',
    path: '/e/mortgage_cases/new',
    icon: Briefcase,
  },
  {
    id: 'qc-team',
    label: 'New Team',
    subtitle: 'Tap the leader, then the people',
    path: '/my-team?tab=teams&new=1',
    icon: Users,
    requiredPermission: 'governance.hr_360_dossiers',
  },
  {
    id: 'qc-leave',
    label: 'Leave Request',
    subtitle: 'Ask for holiday or sick leave',
    path: '/hr-desk?new=leave',
    icon: CalendarDays,
  },
];

function effectivePermissions(user: NonNullable<NavUser>, rbacPermissions?: Record<string, boolean> | null) {
  return rbacPermissions && Object.keys(rbacPermissions).length > 0
    ? rbacPermissions
    : resolveEffectiveRbac(resolveBwRole(user));
}

export function canAccessNavItem(
  item: Pick<BwNavItem, 'id' | 'path' | 'ownerOnly' | 'nonOwnerOnly' | 'requiredPermission'>,
  user: NavUser,
  rbacPermissions?: Record<string, boolean> | null,
  openEntities?: OpenEntities,
): boolean {
  if (!user) return false;
  const owner = isOwnerBwUser(user);
  if (item.nonOwnerOnly) return !owner;
  if (item.ownerOnly) return owner;
  if (owner) return true;
  if (!canOpenEntityPath(item.path, openEntities)) return false;
  const reqPerm = item.requiredPermission ?? NAV_ITEM_PERMISSIONS[item.id];
  if (!reqPerm) return true;
  return canAccessPermission(effectivePermissions(user, rbacPermissions), reqPerm, false);
}

export function getVisibleNavItems(user: NavUser, rbacPermissions?: Record<string, boolean> | null, openEntities?: OpenEntities): BwNavItem[] {
  return BW_NAV.filter((item) => canAccessNavItem(item, user, rbacPermissions, openEntities));
}

export function getQuickCreateItems(user: NavUser, rbacPermissions?: Record<string, boolean> | null, openEntities?: OpenEntities): QuickCreateItem[] {
  return QUICK_CREATE.filter((q) => canAccessNavItem(q, user, rbacPermissions, openEntities));
}

/** Sidebar folders this person can open, without desks they hid on this browser. */
export function navSections(user: NavUser, rbacPermissions?: Record<string, boolean> | null, openEntities?: OpenEntities): SidebarFolderSection[] {
  const { hiddenIds } = readNavLayout();
  return SIDEBAR_FOLDERS.map((folder) => ({
    ...folder,
    items: folder.items.filter((item) => canAccessNavItem(item, user, rbacPermissions, openEntities) && !hiddenIds.includes(item.id)),
  })).filter((folder) => folder.items.length > 0);
}

/** The App Launcher shows the sidebar's folders and desks, optionally with hidden tiles. */
export function launcherApps(
  user: NavUser,
  includeHidden = false,
  rbacPermissions?: Record<string, boolean> | null,
  openEntities?: OpenEntities,
): SidebarFolderSection[] {
  const { hiddenIds } = readNavLayout();
  return SIDEBAR_FOLDERS.map((folder) => ({
    ...folder,
    items: folder.items.filter(
      (item) => canAccessNavItem(item, user, rbacPermissions, openEntities) && (includeHidden || !hiddenIds.includes(item.id)),
    ),
  })).filter((folder) => folder.items.length > 0);
}

/**
 * Preview for the Owner RBAC screens: the folders and desks a role with this permission map sees.
 */
export function previewSidebarFoldersForRbac(
  role: BwRole,
  effectiveRbac: Record<string, boolean>,
  openEntities: ReadonlySet<string>,
): Array<{ id: SidebarFolderId; title: string; items: Array<{ id: string; label: string; path: string }> }> {
  const isOwner = role === 'OWNER';
  return SIDEBAR_FOLDERS.map((folder) => {
    const items = folder.items
      .filter((item) => {
        if (item.nonOwnerOnly) return !isOwner;
        if (item.ownerOnly) return isOwner;
        if (isOwner) return true;
        return canAccessPermission(effectiveRbac, NAV_ITEM_PERMISSIONS[item.id], false) && canOpenEntityPath(item.path, openEntities);
      })
      .map((i) => ({ id: i.id, label: i.label, path: i.path }));
    return { id: folder.id, title: folder.title, items };
  }).filter((f) => f.items.length > 0);
}

function pathMatches(pathname: string, itemPath: string): boolean {
  return pathname === itemPath || (itemPath !== '/home' && itemPath !== '/owner' && pathname.startsWith(`${itemPath}/`));
}

export function findActiveSidebarFolder(
  pathname: string,
  sections: readonly SidebarFolderSection[],
): SidebarFolderId | null {
  if (!pathname) return null;
  const clean = pathname.split('?')[0];
  const folder = sections.find((s) => s.items.some((item) => pathMatches(clean, item.path)));
  return folder?.id ?? null;
}
