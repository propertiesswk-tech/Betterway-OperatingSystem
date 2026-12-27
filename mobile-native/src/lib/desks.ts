import * as WebBrowser from 'expo-web-browser';
import { router, type Href } from 'expo-router';

import { getActiveApiBaseUrl } from './config';
import { openInside } from './inside';

/** The desk list comes from the OS (`/api/v1/desks`): its own sidebar for this person. The app adds no access rule. */
export interface DeskLink {
  id: string;
  label: string;
  path: string;
  description: string;
}
export interface DeskFolder {
  id: string;
  title: string;
  desks: DeskLink[];
}
export interface DesksResponse {
  role: string;
  department: { id: string; name: string } | null;
  folders: DeskFolder[];
  records: { key: string; plural: string }[];
}

export type DeskFieldType =
  | 'text' | 'textarea' | 'int' | 'number' | 'money' | 'percent' | 'date' | 'datetime' | 'select' | 'bool' | 'email' | 'phone' | 'url' | 'ref' | 'json';

export interface DeskField {
  name: string;
  label: string;
  type: DeskFieldType;
  required: boolean;
  readonly: boolean;
  list: boolean;
  section: string;
  help: string;
  ref: string | null;
  default: string | number | boolean | null;
  options: { value: string; label: string }[];
}
export interface DeskDef {
  key: string;
  label: string;
  plural: string;
  description: string;
  title: string[];
  statusField: string | null;
  create: boolean;
  edit: boolean;
  fields: DeskField[];
}
export type DeskRow = Record<string, unknown> & { id: number | string; _title?: string; _labels?: Record<string, string>; maskedFields?: string[] };

/** Desks with their own screen in the app. */
const NATIVE: Record<string, Href> = {
  '/home': '/',
  '/dashboard': '/',
  '/owner': '/',
  '/my-work': '/tasks',
  '/daily-work': '/day-log',
  '/my-expenses': '/expenses',
  '/enquiries': '/enquiries',
  '/assign-work': '/assign-work',
  '/team-leads': '/team-leads',
  '/attendance-sheet': '/attendance-sheet',
  '/pay-salaries': '/pay-salaries',
  '/case-groups': '/case-groups',
  '/advisor-desk': '/advisor-desk',
  '/my-team': '/my-team',
  '/pipeline': '/pipeline',
  '/mortgage-desk': '/calculator',
  '/calculators': '/utilities',
  '/coordinator': '/bank-logins',
  '/client-vault': '/my-cases',
  '/commissions': '/office/commissions',
  '/decisions': '/approvals',
  '/reports': '/reports',
  '/social-media': '/social-media',
  '/cold-calling': '/call-sheet',
  '/team': '/team',
  '/hr-desk': '/hr/leave',
  '/check-in': '/check-in',
  '/check-ins': '/check-ins',
  '/reception-qr': '/check-in',
  '/field-duty': '/field-duty',
  '/warnings': '/office/warnings',
  '/digital-cards': '/digital-card',
  '/academy': '/academy',
  '/invoice-designer': '/office/invoices',
  '/word-studio': '/letters',
  '/document-tools': '/scan',
  '/mobile-apps': '/apps',
};

/** Desks whose main list is one record type; the app shows that list. */
const RECORDS: Record<string, string> = {
  '/crm': 'leads',
  '/expenses': 'expenses',
  '/withdrawals': 'deal_withdrawals',
  '/partners': 'partner_agencies',
  '/compliance': 'kyc_checks',
  '/recycle-bin': 'recycle_bin_requests',
  '/documents': 'generated_docs',
};

export type DeskTarget = { kind: 'native'; href: Href } | { kind: 'records'; entity: string } | { kind: 'inside' } | { kind: 'browser' };

export function deskTarget(path: string, records: ReadonlySet<string>): DeskTarget {
  if (path === '/inside') return { kind: 'inside' };
  const native = NATIVE[path];
  if (native) return { kind: 'native', href: native };
  const entity = path.startsWith('/e/') ? path.slice(3) : RECORDS[path];
  if (entity && records.has(entity)) return { kind: 'records', entity };
  return { kind: 'browser' };
}

export function openDesk(path: string, records: ReadonlySet<string>): void {
  const target = deskTarget(path, records);
  if (target.kind === 'native') router.push(target.href);
  else if (target.kind === 'records') router.push({ pathname: '/records/[entity]', params: { entity: target.entity } });
  else if (target.kind === 'inside') void openInside();
  else void WebBrowser.openBrowserAsync(`${getActiveApiBaseUrl()}${path}`);
}

const NUMBERS = new Set<DeskFieldType>(['money', 'number', 'percent', 'int']);

/** How a stored value reads on screen; blank for nothing. */
export function showValue(f: DeskField, row: DeskRow): string {
  const v = row[f.name];
  if (v === null || v === undefined || v === '') return '';
  if (f.type === 'ref') return row._labels?.[f.name] || `#${String(v)}`;
  if (f.type === 'bool') return v === true || v === 1 || v === '1' ? 'Yes' : 'No';
  if (f.type === 'select') return f.options.find((o) => o.value === String(v))?.label ?? String(v);
  if (f.type === 'money' && Number.isFinite(Number(v))) return Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (f.type === 'percent') return `${String(v)}%`;
  if (f.type === 'datetime') return String(v).slice(0, 16).replace('T', ' ');
  return typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v);
}

/** The text typed in a form as the server stores it; an unreadable number is returned as typed so the server refuses it. */
export function toStored(f: DeskField, text: string): string | number | null {
  const s = text.trim();
  if (!s) return null;
  if (!NUMBERS.has(f.type)) return s;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : s;
}

/** Only what changed is sent, so an edit never overwrites what a colleague saved meanwhile in another field. */
export function changedValues(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => String(v ?? '') !== String(before[k] ?? '')));
}
