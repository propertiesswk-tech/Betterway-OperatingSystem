/**
 * Office suite records: custom tax invoices, agent commissions with payment records, the warning register,
 * sticky notes / alerts / alarms, owner-defined form layouts and the company-wide UI theme.
 * Client-safe (no server imports). Stored as JSON in `app_settings` by src/lib/office/store.ts.
 */

import type { AttachmentItem, TaskFollowUpEntry, TaskFollowUpStage } from '@/lib/workspace/attachments-types';

export const OFFICE_COLLECTIONS = ['invoices', 'commissions', 'warnings', 'notes'] as const;
export type OfficeCollection = (typeof OFFICE_COLLECTIONS)[number];

export const ADMIN_ROLES = new Set(['OWNER', 'OFFICE_ADMIN']);
/** Roles that may post notes / alerts / alarms to the whole team or to another person. */
export const SUPERVISOR_ROLES = new Set(['OWNER', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'HR_MANAGER', 'OFFICE_ADMIN']);

/* ------------------------------------------------------------------ custom fields */

export type CustomFieldType = 'text' | 'number' | 'date' | 'textarea' | 'select';

export interface CustomField {
  key: string;
  label: string;
  type: CustomFieldType;
  options?: string[];
  /** Section heading the field appears under; a new name creates a new section on the form. */
  section: string;
}

export interface FormLayout {
  /** Extra fields / columns the Owner added. */
  fields: CustomField[];
  /** Built-in field and column keys the Owner hid. */
  hidden: string[];
}

export type FormLayouts = Record<string, FormLayout>;

export const EMPTY_LAYOUT: FormLayout = { fields: [], hidden: [] };

/**
 * Owner-customisable screens on existing pages (CRM, pipeline, HR, accounts) and who may read / write the
 * values of their extra fields. Values live in app_settings `office:extras:<scope>`.
 */
const PIPELINE_ROLES = ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER', 'ADVISOR'];
const PIPELINE_FULL_ROLES = ['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'];

export const PAGE_SCOPES: Record<string, { label: string; roles: string[] | 'all'; ownRows?: { table: string; column: string; fullRoles: string[] } }> = {
  'page:crm_leads': { label: 'CRM · leads & enquiries', roles: PIPELINE_ROLES, ownRows: { table: 'leads', column: 'assigned_to', fullRoles: PIPELINE_FULL_ROLES } },
  'page:crm_contacts': { label: 'CRM · contacts & clients', roles: PIPELINE_ROLES, ownRows: { table: 'contacts', column: 'assigned_advisor_id', fullRoles: PIPELINE_FULL_ROLES } },
  'page:crm_vault': { label: 'CRM · client vault', roles: PIPELINE_ROLES, ownRows: { table: 'vault_leads', column: 'assigned_to', fullRoles: ['OWNER', 'OFFICE_ADMIN'] } },
  'page:crm_followups': { label: 'CRM · follow-ups & calls', roles: PIPELINE_ROLES, ownRows: { table: 'tasks', column: 'assigned_to', fullRoles: PIPELINE_FULL_ROLES } },
  'page:cold_calling': { label: 'Cold Calling · dial sheet', roles: PIPELINE_ROLES },
  'page:cold_followups': { label: 'Cold Calling · follow-ups', roles: PIPELINE_ROLES },
  'page:home_tasks': { label: 'Home · assigned tasks', roles: 'all' },
  'page:expenses_hub': { label: 'Expenses & Petty Cash · full ledger', roles: 'all' },
  'page:pipeline_cases': { label: 'Deals board · mortgage cases', roles: PIPELINE_ROLES, ownRows: { table: 'mortgage_cases', column: 'advisor_id', fullRoles: PIPELINE_FULL_ROLES } },
  'page:hr_staff': { label: 'HR · staff records', roles: ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'] },
  // staff fill extra fields on their own leave requests; HR sees and edits all of them
  'page:hr_leaves': { label: 'HR · leave requests', roles: 'all', ownRows: { table: 'hr_leave_requests', column: 'user_id', fullRoles: ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'] } },
  'page:hr_visas': { label: 'HR · visas & Emirates IDs', roles: ['OWNER', 'HR_MANAGER', 'OFFICE_ADMIN'] },
  'page:acc_invoices': { label: 'Accounts · tax invoices', roles: ['OWNER', 'OFFICE_ADMIN'] },
  'page:acc_receipts': { label: 'Accounts · receipts', roles: ['OWNER', 'OFFICE_ADMIN'] },
  'page:acc_expenses': { label: 'Accounts · supplier bills', roles: ['OWNER', 'OFFICE_ADMIN'] },
  'page:acc_payouts': { label: 'Accounts · payments', roles: ['OWNER', 'OFFICE_ADMIN'] },
  'page:acc_matching': { label: 'Accounts · bank matching', roles: ['OWNER', 'OFFICE_ADMIN'] },
  'page:acc_reports': { label: 'Accounts · profit, balance & VAT', roles: ['OWNER', 'OFFICE_ADMIN'] },
};

export function canUseScope(scope: string, role: string | undefined): boolean {
  if (scope.startsWith('master:')) return ADMIN_ROLES.has(role ?? '');
  const def = PAGE_SCOPES[scope];
  if (!def || !role) return false;
  return def.roles === 'all' || def.roles.includes(role);
}

/** Forms whose layout the Owner can change from the "Customise form" panel. */
export const CUSTOMISABLE_FORMS: Record<string, string> = {
  invoice: 'Tax invoice',
  commission: 'Agent commission',
  warning: 'Warning letter',
  note: 'Sticky note / alarm',
  board: 'Home board columns',
};

/* ------------------------------------------------------------------ invoices */

export interface InvoiceParty {
  name: string;
  company: string;
  trn: string;
  address: string;
  contactPerson: string;
  phone: string;
  email: string;
}

export interface BankDetails {
  accountName: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  iban: string;
  swift: string;
  /** India only: IFSC branch code. */
  ifsc: string;
  country: string;
  currency: string;
}

export interface InvoiceLine {
  id: string;
  description: string;
  qty: number;
  rate: number;
  vatPct: number;
}

export type InvoiceStatus = 'Draft' | 'Issued' | 'Paid' | 'Cancelled';
export type InvoiceKind = 'Tax Invoice' | 'Proforma Invoice' | 'Credit Note' | 'Commission Invoice';

export interface Invoice {
  id: string;
  kind: InvoiceKind;
  number: string;
  issueDate: string;
  supplyDate: string;
  dueDate: string;
  currency: string;
  status: InvoiceStatus;
  seller: InvoiceParty;
  client: InvoiceParty;
  /** Where the client pays (our account). */
  payTo: BankDetails;
  /** The client / party's own account, e.g. for refunds or commission payouts. */
  clientBank: BankDetails;
  lines: InvoiceLine[];
  notes: string;
  terms: string;
  extra: Record<string, string>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export const UAE_VAT_PCT = 5;

const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function lineAmount(l: InvoiceLine): number {
  return round2(Number(l.qty) * Number(l.rate));
}

/** UAE FTA style: VAT per line, rounded to fils, totals summed from rounded lines. */
export function invoiceTotals(lines: InvoiceLine[]) {
  let subtotal = 0;
  let vat = 0;
  const byRate = new Map<number, { taxable: number; vat: number }>();
  for (const l of lines) {
    const amt = lineAmount(l);
    const v = round2((amt * Number(l.vatPct || 0)) / 100);
    subtotal += amt;
    vat += v;
    const r = Number(l.vatPct || 0);
    const cur = byRate.get(r) ?? { taxable: 0, vat: 0 };
    byRate.set(r, { taxable: round2(cur.taxable + amt), vat: round2(cur.vat + v) });
  }
  subtotal = round2(subtotal);
  vat = round2(vat);
  return { subtotal, vat, total: round2(subtotal + vat), byRate: [...byRate.entries()].map(([rate, x]) => ({ rate, ...x })) };
}

export function emptyParty(): InvoiceParty {
  return { name: '', company: '', trn: '', address: '', contactPerson: '', phone: '', email: '' };
}

export function emptyBank(currency = 'AED', country = 'United Arab Emirates'): BankDetails {
  return { accountName: '', bankName: '', branch: '', accountNumber: '', iban: '', swift: '', ifsc: '', country, currency };
}

/** UAE IBAN: AE + 2 check digits + 3-digit bank code + 16-digit account = 23 chars. Generic mod-97 check for any country. */
export function isValidIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (iban.startsWith('AE') && iban.length !== 23) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

export const isValidSwift = (s: string) => /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(s.replace(/\s+/g, '').toUpperCase());
export const isValidIfsc = (s: string) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test(s.replace(/\s+/g, '').toUpperCase());
/** UAE Tax Registration Number: 15 digits. */
export const isValidTrn = (s: string) => /^\d{15}$/.test(s.replace(/\s+/g, ''));

export function nextInvoiceNumber(
  existing: Pick<Invoice, 'number'>[],
  prefix = 'BW-INV',
  year = Number(dubaiToday().slice(0, 4)),
): string {
  const head = `${prefix}-${year}-`;
  const max = existing.reduce((m, i) => {
    if (!i.number?.startsWith(head)) return m;
    const n = Number(i.number.slice(head.length));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `${head}${String(max + 1).padStart(4, '0')}`;
}

/* ------------------------------------------------------------------ agent commissions */

export type PaymentMethod = 'Bank transfer' | 'Cheque' | 'Cash' | 'Card' | 'Other';

export interface CommissionPayment {
  id: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  note: string;
}

export type CommissionStatus = 'Pending' | 'Partly paid' | 'Paid' | 'On hold' | 'Cancelled';

export interface AgentCommission {
  id: string;
  agentName: string;
  agentType: 'In-house advisor' | 'External agent' | 'Referral partner' | 'Agency';
  /** Set when the agent is a staff user, so they can see their own record. */
  agentUserId: string;
  agentCompany: string;
  agentPhone: string;
  agentEmail: string;
  agentBank: BankDetails;
  clientName: string;
  caseRef: string;
  bank: string;
  loanAmount: number;
  commissionPct: number;
  /** Agreed commission before VAT; when 0 it is loanAmount x commissionPct. */
  commissionAmount: number;
  vatPct: number;
  currency: string;
  dealDate: string;
  status: CommissionStatus;
  payments: CommissionPayment[];
  notes: string;
  extra: Record<string, string>;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export function commissionFigures(c: Pick<AgentCommission, 'loanAmount' | 'commissionPct' | 'commissionAmount' | 'vatPct' | 'payments'>) {
  const safeLoan = Math.max(0, Number.isFinite(Number(c.loanAmount)) ? Number(c.loanAmount) : 0);
  const safePct = Math.max(0, Number.isFinite(Number(c.commissionPct)) ? Number(c.commissionPct) : 0);
  const safeCommAmt = Math.max(0, Number.isFinite(Number(c.commissionAmount)) ? Number(c.commissionAmount) : 0);
  const safeVatPct = Math.max(0, Number.isFinite(Number(c.vatPct)) ? Number(c.vatPct) : 0);
  const base = round2(safeCommAmt > 0 ? safeCommAmt : (safeLoan * safePct) / 100);
  const vat = round2((base * safeVatPct) / 100);
  const gross = round2(base + vat);
  const paid = round2(
    (c.payments ?? []).reduce((s, p) => {
      const amt = Number(p?.amount);
      return s + (Number.isFinite(amt) && amt > 0 ? amt : 0);
    }, 0),
  );
  return { base, vat, gross, paid, balance: round2(Math.max(0, gross - paid)) };
}

export function deriveCommissionStatus(c: AgentCommission): CommissionStatus {
  if (c.status === 'On hold' || c.status === 'Cancelled') return c.status;
  const f = commissionFigures(c);
  if (f.paid <= 0) return 'Pending';
  return f.balance <= 0.009 ? 'Paid' : 'Partly paid';
}

/* ------------------------------------------------------------------ warnings */

export const WARNING_LEVELS = ['Verbal warning', 'First written warning', 'Second written warning', 'Final written warning', 'Suspension', 'Termination notice'] as const;
export const WARNING_CATEGORIES = ['Attendance & punctuality', 'Conduct & behaviour', 'Performance & targets', 'Policy breach', 'Compliance / CBUAE / PDPL', 'Client complaint', 'Other'] as const;

export interface WarningRecord {
  id: string;
  refNo: string;
  employeeId: string;
  employeeName: string;
  employeeDesignation: string;
  department: string;
  level: (typeof WARNING_LEVELS)[number];
  category: (typeof WARNING_CATEGORIES)[number];
  incidentDate: string;
  issuedDate: string;
  subject: string;
  details: string;
  previousWarnings: string;
  actionRequired: string;
  consequence: string;
  reviewDate: string;
  witness: string;
  acknowledged: boolean;
  acknowledgedAt: string;
  employeeResponse: string;
  status: 'Open' | 'Closed' | 'Withdrawn';
  extra: Record<string, string>;
  issuedBy: string;
  issuedByName: string;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ notes / alerts / alarms */

export type NoteKind = 'note' | 'alert' | 'alarm';
export const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink', 'orange', 'violet'] as const;
export const NOTE_BG: Record<(typeof NOTE_COLORS)[number], string> = {
  yellow: '#fdf3c4',
  green: '#d9f0de',
  blue: '#dbe7fb',
  pink: '#fbdbe6',
  orange: '#fde2c4',
  violet: '#e8ddfa',
};

export interface OfficeNote {
  id: string;
  kind: NoteKind;
  title: string;
  body: string;
  color: (typeof NOTE_COLORS)[number];
  customBgHex?: string;
  customTextHex?: string;
  fontStyle?: StickyFontStyle;
  fontSizePx?: number;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  tags?: string[];
  /** 'me' = private to the creator, 'all' = whole team, otherwise a user id. */
  audience: string;
  audienceName: string;
  /** Local date-time "YYYY-MM-DDTHH:mm" in Dubai time for alarms. */
  alarmAt: string;
  repeatDaily: boolean;
  pinned: boolean;
  done: boolean;
  /** Users who dismissed this alert / today's alarm ("userId" or "userId@YYYY-MM-DD" for daily alarms). */
  dismissedBy: string[];
  extra: Record<string, string>;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ home board */

export interface BoardTask {
  id: string;
  title: string;
  description?: string;
  priority: string;
  status: string;
  dueDate: string;
  due_date?: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  assigned_to?: string;
  created_by?: string;
  case_id?: string | null;
  completedAt: string | null;
  completed_at?: string | null;
  followUpStage?: TaskFollowUpStage;
  nextFollowUpDate?: string | null;
  nextFollowUpTime?: string | null;
  lastFollowUpAt?: string | null;
  contactName?: string;
  contactPhone?: string;
  bankName?: string;
  attachments?: AttachmentItem[];
  followUps?: TaskFollowUpEntry[];
  attachmentCount?: number;
  followUpCount?: number;
}

export interface BoardStaff {
  id: string;
  name: string;
  designation: string;
  department: string;
  dailyTasks: number;
  completedToday: number;
  openOverdue: number;
  closingsToday: number;
  closingsMonth: number;
  closingsMonthAmount: number;
}

export interface BoardDepartment {
  key: string;
  label: string;
  staff: BoardStaff[];
  totals: { dailyTasks: number; completedToday: number; closingsToday: number; closingsMonth: number; closingsMonthAmount: number };
}

export interface BoardPayload {
  date: string;
  departments: BoardDepartment[];
  tasks: BoardTask[];
}

/** The three working departments on the home board; staff departments map onto them by keyword. */
export const BOARD_DEPARTMENTS: Array<{ key: string; label: string; match: RegExp }> = [
  { key: 'sales', label: 'Sales & Business Development', match: /sales|business|advis|management|owner/i },
  { key: 'operations', label: 'Operations & Coordination', match: /operation|coordinat|admin|credit|processing/i },
  { key: 'support', label: 'HR, Marketing & Accounts', match: /hr|human|market|digital|account|finance|it/i },
];

export function boardDepartmentFor(department: string): string {
  return BOARD_DEPARTMENTS.find((d) => d.match.test(department))?.key ?? 'support';
}

/* ------------------------------------------------------------------ helpers */

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function dubaiToday(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d);
}

/** "YYYY-MM-DDTHH:mm" in Dubai time. */
export function dubaiNowLocal(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hh = g('hour') === '24' ? '00' : g('hour');
  return `${g('year')}-${g('month')}-${g('day')}T${hh}:${g('minute')}`;
}

/** Is this alarm due now for this user, and not yet dismissed? */
export function alarmIsDue(n: OfficeNote, userId: string, nowLocal = dubaiNowLocal()): boolean {
  if (n.kind !== 'alarm' || n.done || !n.alarmAt) return false;
  const today = nowLocal.slice(0, 10);
  if (n.repeatDaily) {
    const time = n.alarmAt.slice(11, 16);
    if (n.alarmAt.slice(0, 10) > today) return false;
    return nowLocal.slice(11, 16) >= time && !n.dismissedBy.includes(`${userId}@${today}`);
  }
  return nowLocal >= n.alarmAt && !n.dismissedBy.includes(userId);
}

/* ------------------------------------------------------------------ page sections & god-level UI customizer */

export type CustomBlockKind = 'spreadsheet' | 'table' | 'dashboard' | 'template' | 'sticky_note' | 'files';

export interface CustomStorageFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  downloadUrl: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface SpreadsheetBlockData {
  columns: string[];
  rows: string[][];
}

export interface CustomTableColumn {
  id: string;
  label: string;
  type: 'text' | 'number' | 'currency' | 'date' | 'status' | 'check' | 'link';
}

export interface CustomTableRow {
  id: string;
  cells: Record<string, string>;
}

export interface TableBlockData {
  columns: CustomTableColumn[];
  rows: CustomTableRow[];
}

export interface DashboardCardItem {
  id: string;
  label: string;
  value: string;
  subtext?: string;
  accent: 'emerald' | 'gold' | 'navy' | 'rose';
  progressPct?: number;
}

export interface DashboardBlockData {
  summary?: string;
  cards: DashboardCardItem[];
  links?: Array<{ id: string; label: string; url: string }>;
}

export interface TemplateFieldItem {
  id: string;
  kind: 'field' | 'checklist' | 'note';
  label: string;
  value: string;
  checked?: boolean;
}

export interface TemplateBlockData {
  subtitle?: string;
  items: TemplateFieldItem[];
}

export type StickyFontStyle = 'normal' | 'serif' | 'mono' | 'handwritten';

export interface StickyNoteBlockData {
  color: (typeof NOTE_COLORS)[number];
  customBgHex?: string;
  customTextHex?: string;
  fontStyle?: StickyFontStyle;
  fontSizePx?: number;
  title: string;
  body: string;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  tags?: string[];
  pinnedToStickyBoard?: boolean;
}

export interface CustomBlock {
  id: string;
  kind: CustomBlockKind;
  title: string;
  spreadsheet?: SpreadsheetBlockData;
  table?: TableBlockData;
  dashboard?: DashboardBlockData;
  template?: TemplateBlockData;
  stickyNote?: StickyNoteBlockData;
  files?: CustomStorageFile[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomSubSection {
  id: string;
  title: string;
  blocks: CustomBlock[];
}

export interface CustomSubPage {
  id: string;
  title: string;
  description?: string;
  blocks: CustomBlock[];
  subSections?: CustomSubSection[];
}

/** A sticky note dragged & pasted freely anywhere on any OS page. */
export interface FreeStickyNote {
  id: string;
  title: string;
  body: string;
  color: (typeof NOTE_COLORS)[number];
  customBgHex?: string;
  customTextHex?: string;
  widthPx?: number;
  fontSizePx?: number;
  fontStyle?: StickyFontStyle;
  rotationDeg?: number;
  tags?: string[];
  /** Horizontal anchor percentage (0..82) relative to the page content container. */
  xPct: number;
  /** Vertical offset in pixels from top of the page content container. */
  yPx: number;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  createdAt: string;
  updatedAt: string;
}

/** Built-in section heading overrides created by the Owner/Admin on any page. */
export type SectionRenameMap = Record<string, { title?: string }>;

/** Per-element visual & text overrides created in Edit UI mode on any page. */
export interface ElementVisualOverride {
  text?: string;
  color?: string;
  bgColor?: string;
  borderColor?: string;
  fontSizePx?: number;
  fontWeight?: string;
  fontStyle?: 'normal' | 'italic';
  textTransform?: 'none' | 'uppercase' | 'capitalize';
  borderRadiusPx?: number;
  paddingPx?: number;
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  hidden?: boolean;
}

/** Per-section card visual override created in Edit UI mode. */
export interface SectionVisualOverride {
  bgColor?: string;
  textColor?: string;
  borderColor?: string;
  radiusPx?: number;
  shadow?: 'none' | 'sm' | 'md' | 'lg';
  accentStyle?: 'none' | 'gold-top' | 'emerald-left' | '21st-beam' | '21st-glass';
}

/** Custom module added inside "All sections" on the Home launcher (renders at /os/custom/<slug>). */
export type CustomModuleTone = 'navy' | 'champ' | 'oasis' | 'ocean' | 'dune' | 'plum';

export interface CustomModuleDef {
  key: string;
  slug: string;
  label: string;
  blurb: string;
  tone: CustomModuleTone;
  iconName: string;
  ownerOnly?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Owner/Admin override for any built-in module in "All sections" (rename, edit blurb, recolor, hide). */
export interface ModuleOverride {
  label?: string;
  blurb?: string;
  tone?: CustomModuleTone;
  hidden?: boolean;
}

export interface CustomModulesStore {
  eyebrow?: string;
  heading?: string;
  modules: CustomModuleDef[];
  overrides: Record<string, ModuleOverride>;
  order: string[];
}

/** A sticky note moved/pinned directly onto the Home 3-sticky-note board (persisted lifelong until deleted). */
export interface PinnedStickyBoardItem {
  id: string;
  sourcePage: string;
  sourceSectionId?: string;
  sourceBlockId?: string;
  sourceOfficeNoteId?: string;
  title: string;
  body: string;
  color: (typeof NOTE_COLORS)[number];
  customBgHex?: string;
  customTextHex?: string;
  fontStyle?: StickyFontStyle;
  fontSizePx?: number;
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

/** Full customisation override for each built-in Department Sticky Note (Sales, Operations, Support) on the Home Board. */
export interface DeptStickyOverride {
  label?: string;
  subtitle?: string;
  color?: (typeof NOTE_COLORS)[number];
  customBgHex?: string;
  customTextHex?: string;
  fontStyle?: StickyFontStyle;
  kpiLabels?: [string, string, string];
  checklist?: Array<{ id: string; text: string; done: boolean }>;
  tags?: string[];
}

/** Full layout state of the Home 3-sticky-note board (supports drag-and-drop reorder, swap, replace & inside-sticky editing). */
export interface StickyBoardState {
  items: PinnedStickyBoardItem[];
  /** Unified drag order of slot IDs: 'dept:sales', 'dept:operations', 'dept:support', and custom item IDs. */
  slotOrder: string[];
  /** Department keys hidden or replaced by the Owner/Admin (restorable anytime). */
  hiddenDepts: string[];
  /** Full per-department sticky note content & style overrides (heading, subtitle, colors, KPI labels, checklist, tags). */
  deptOverrides?: Record<string, DeptStickyOverride>;
}

/** A section the Owner/Admin added to a page (supports nested sub-pages, sub-sections, Excel sheets, tables, dashboards, templates, file storage & sticky notes). */
export interface AddedSection {
  id: string;
  title: string;
  body: string;
  position: 'top' | 'bottom' | 'sticky-board';
  tone: 'plain' | 'green' | 'gold' | 'note';
  stickyColor?: (typeof NOTE_COLORS)[number];
  pinnedToStickyBoard?: boolean;
  pages?: CustomSubPage[];
  blocks?: CustomBlock[];
  createdAt?: string;
  updatedAt?: string;
}

/** Owner/Admin layout for one page (pathname + ?tab): built-in section keys to hide, renamed headings, per-element & per-section visual/text overrides, added sections & free-dragged sticky notes. */
export interface PageLayout {
  hidden: string[];
  added: AddedSection[];
  renamed?: SectionRenameMap;
  freeStickies?: FreeStickyNote[];
  textOverrides?: Record<string, string>;
  elementStyles?: Record<string, ElementVisualOverride>;
  sectionStyles?: Record<string, SectionVisualOverride>;
}

/** Stable key for a built-in section: its heading with numbers blanked (so counts like "(12)" don't change it). */
export function sectionKeyFromHeading(heading: string): string {
  return heading.replace(/\d[\d,.]*/g, '#').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Pure client-side Excel formula evaluator (no backend business logic). Supports =SUM(A1:A5), =AVG(...), =COUNT(...), =MIN(...), =MAX(...), and basic cell math. */
export function evaluateSpreadsheetCell(raw: string, rows: string[][]): string {
  const s = String(raw ?? '').trim();
  if (!s.startsWith('=')) return s;
  const expr = s.slice(1).trim();

  const colIndex = (letters: string): number => {
    let idx = 0;
    for (const ch of letters.toUpperCase()) {
      idx = idx * 26 + (ch.charCodeAt(0) - 64);
    }
    return idx - 1;
  };

  const readNumOrNull = (r: number, c: number): number | null => {
    const val = String(rows[r]?.[c] ?? '').trim();
    if (!val || val.startsWith('=')) return null;
    const cleaned = val.replace(/[^0-9.-]/g, '');
    if (!cleaned || !/\d/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const readNum = (r: number, c: number): number => readNumOrNull(r, c) ?? 0;

  const MAX_RANGE_CELLS = 10_000;
  const rangeValues = (startRef: string, endRef: string): { all: number[]; numeric: number[] } => {
    const m1 = /^([A-Z]+)(\d+)$/i.exec(startRef.trim());
    const m2 = /^([A-Z]+)(\d+)$/i.exec(endRef.trim());
    if (!m1 || !m2) return { all: [], numeric: [] };
    const c1 = Math.max(0, colIndex(m1[1]));
    const r1 = Math.max(0, Number(m1[2]) - 1);
    const c2 = Math.max(0, colIndex(m2[1]));
    const r2 = Math.max(0, Number(m2[2]) - 1);
    const minR = Math.min(r1, r2);
    const maxR = Math.min(Math.max(r1, r2), Math.max(rows.length - 1, minR + 500));
    const minC = Math.min(c1, c2);
    const maxC = Math.max(c1, c2);
    const all: number[] = [];
    const numeric: number[] = [];
    let visited = 0;
    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        if (++visited > MAX_RANGE_CELLS) return { all, numeric };
        const parsed = readNumOrNull(r, c);
        all.push(parsed ?? 0);
        if (parsed !== null) numeric.push(parsed);
      }
    }
    return { all, numeric };
  };

  const fnMatch = /^(SUM|AVG|AVERAGE|COUNT|MIN|MAX)\(([^)]+)\)$/i.exec(expr);
  if (fnMatch) {
    const fn = fnMatch[1].toUpperCase();
    const arg = fnMatch[2].trim();
    let nums: number[] = [];
    let numericCells: number[] = [];
    if (arg.includes(':')) {
      const [startRef, endRef] = arg.split(':');
      const rv = rangeValues(startRef, endRef);
      nums = rv.all;
      numericCells = rv.numeric;
    } else {
      for (const tok of arg.split(',')) {
        const trimmed = tok.trim();
        const cm = /^([A-Z]+)(\d+)$/i.exec(trimmed);
        if (cm) {
          const parsed = readNumOrNull(Number(cm[2]) - 1, colIndex(cm[1]));
          nums.push(parsed ?? 0);
          if (parsed !== null) numericCells.push(parsed);
        } else if (trimmed && /\d/.test(trimmed) && Number.isFinite(Number(trimmed))) {
          const n = Number(trimmed);
          nums.push(n);
          numericCells.push(n);
        } else {
          nums.push(0);
        }
      }
    }
    if (nums.length === 0) return '0';
    let ans = 0;
    if (fn === 'SUM') ans = nums.reduce((a, b) => a + b, 0);
    else if (fn === 'AVG' || fn === 'AVERAGE') ans = nums.reduce((a, b) => a + b, 0) / nums.length;
    else if (fn === 'COUNT') ans = numericCells.length;
    else if (fn === 'MIN') ans = numericCells.length > 0 ? Math.min(...numericCells) : 0;
    else if (fn === 'MAX') ans = numericCells.length > 0 ? Math.max(...numericCells) : 0;
    return Number.isInteger(ans) ? ans.toLocaleString() : ans.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  // Simple cell arithmetic (e.g. =A1+B1 or =B2*C2)
  const arithMatch = /^([A-Z]+)(\d+)\s*([+\-*/])\s*([A-Z]+)(\d+)$/i.exec(expr);
  if (arithMatch) {
    const a = readNum(Number(arithMatch[2]) - 1, colIndex(arithMatch[1]));
    const b = readNum(Number(arithMatch[5]) - 1, colIndex(arithMatch[4]));
    const op = arithMatch[3];
    const ans = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : b !== 0 ? a / b : 0;
    return Number.isInteger(ans) ? ans.toLocaleString() : ans.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  return s;
}
