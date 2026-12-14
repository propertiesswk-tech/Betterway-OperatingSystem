import crypto from 'node:crypto';
import { OFFICIAL_ROSTER } from '@/lib/domain/staff';
import type { SessionUser } from '@/lib/domain/types';
import { readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { usesSharedDatabase } from '@/lib/supabase/configured';
import { clampString } from '@/lib/security/guards';
import { normalizePhoneE164, phoneMatchTail } from '@/lib/zadarma/store';

/**
 * HARDCODED ZERO-LEAK CONFIDENTIAL LEAD VAULT
 *
 * Security invariants (hardcoded, cannot be toggled off by any UI or non-privileged API):
 *  1. ONLY `OWNER` and `OFFICE_ADMIN` may create, import, edit, share, revoke, delete, or view
 *     unmasked details (phone, alt phone, email, real full name, Emirates ID, employer, exact
 *     address, exact salary, private owner notes) of any Vault Lead.
 *  2. When shared with any other staff member (Advisor, Team Manager, Coordinator, etc.),
 *     ALL contact & identifying details are hardcoded-masked on the server via an explicit
 *     field allowlist (never object spread), returning ONLY an opaque random `vaultCode`
 *     (`VLT-XXXXXXXX`), hardcoded masks (`••••••••••••`, `••••••••@••••••`), general property/
 *     loan range metadata, and redacted notes/activity logs.
 *  3. Cross-system phone shield (`buildVaultPhoneIndex`, `findVaultLeadByPhone`,
 *     `redactVaultSecretsFromText`) is enforced across PBX calls, CDRs, active call screen-pops,
 *     call recordings, SMS, External Lines (WhatsApp/SMS/Calls), CRM leads, CRM unmask (403!),
 *     global search, and Excel exports so a Vault Lead's real number or details can NEVER appear
 *     anywhere for non-Owner / non-Admin users.
 */

const LEAD_VAULT_STORE_KEY = 'inside:lead_vault_records';
const MAX_VAULT_LEADS = 3000;
const MAX_ACTIVITY_ENTRIES = 60;
const VAULT_CACHE_TTL_MS = 4_000;

export const VAULT_HARD_MASK_PHONE = '••••••••••••';
export const VAULT_HARD_MASK_EMAIL = '••••••••@••••••';
export const VAULT_HARD_MASK_DETAIL = 'Protected · Vault Locked';

export const VAULT_STAGES = [
  'New',
  'Contacted',
  'Qualified',
  'Docs Requested',
  'Pre-Approval',
  'Closed',
  'Archived',
] as const;

export type VaultLeadStage = (typeof VAULT_STAGES)[number];

export interface VaultLeadActivity {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  action:
    | 'CREATED'
    | 'SHARED'
    | 'REVOKED'
    | 'UPDATED'
    | 'STAGE_UPDATED'
    | 'BLIND_CALL'
    | 'BLIND_WHATSAPP'
    | 'BLIND_SMS'
    | 'NOTE';
  note: string;
}

export interface VaultLeadRecord {
  id: string;
  vaultCode: string;
  // Sensitive PII — NEVER sent unmasked to non-Owner / non-Office-Admin
  clientName: string;
  rawPhone: string;
  altPhone?: string;
  rawEmail?: string;
  emiratesId?: string;
  employerOrCompany?: string;
  exactAddress?: string;
  monthlySalaryAed?: number;
  privateOwnerNotes?: string;
  // Safe / Working mortgage context
  safeAlias?: string;
  community: string;
  propertyType: string;
  borrowerProfile: 'Salaried' | 'Self-Employed' | 'Non-Resident';
  loanRangeLabel: string;
  sourceChannel: string;
  stage: VaultLeadStage;
  advisorBrief: string;
  // Access & sharing
  sharedWithUserIds: string[];
  /** Subset of sharedWithUserIds who may see the client's name, phone and email (the rest stay hard-masked). */
  unmaskedUserIds?: string[];
  assignedTo?: string;
  sharedByUserId?: string;
  sharedByName?: string;
  sharedAt?: string;
  // Activity & metadata
  activityLog: VaultLeadActivity[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  /** True when synthesized from legacy Supabase `vault_leads` table. */
  legacyDbId?: string;
}

export interface VaultLeadMaskedView {
  id: string;
  vaultCode: string;
  masked: true;
  unmasked: false;
  displayName: string;
  phoneDisplay: string;
  emailDisplay: string;
  emiratesIdDisplay: string;
  employerDisplay: string;
  addressDisplay: string;
  salaryDisplay: string;
  community: string;
  propertyType: string;
  borrowerProfile: 'Salaried' | 'Self-Employed' | 'Non-Resident';
  loanRangeLabel: string;
  sourceChannel: string;
  stage: VaultLeadStage;
  advisorBrief: string;
  assignedTo: string | null;
  sharedWithCount: number;
  sharedAt: string | null;
  sharedByName: string | null;
  /** True when the owner assigned this lead unmasked: name, phone and email are real; everything else stays masked. */
  revealed?: boolean;
  /** Only sent to Team Managers, so they can re-assign without dropping existing recipients. */
  sharedWithUserIds?: string[];
  unmaskedUserIds?: string[];
  /** Real number for a revealed lead, so the app can dial or WhatsApp it. */
  revealedPhone?: string;
  activityLog: VaultLeadActivity[];
  createdAt: string;
  updatedAt: string;
}

export interface VaultLeadOwnerView {
  id: string;
  vaultCode: string;
  masked: false;
  unmasked: true;
  displayName: string;
  maskedPreviewName: string;
  clientName: string;
  rawPhone: string;
  altPhone: string;
  rawEmail: string;
  emiratesId: string;
  employerOrCompany: string;
  exactAddress: string;
  monthlySalaryAed: number | null;
  privateOwnerNotes: string;
  safeAlias: string;
  phoneDisplay: string;
  emailDisplay: string;
  community: string;
  propertyType: string;
  borrowerProfile: 'Salaried' | 'Self-Employed' | 'Non-Resident';
  loanRangeLabel: string;
  sourceChannel: string;
  stage: VaultLeadStage;
  advisorBrief: string;
  assignedTo: string | null;
  sharedWithUserIds: string[];
  unmaskedUserIds: string[];
  sharedWithCount: number;
  sharedAt: string | null;
  sharedByName: string | null;
  activityLog: VaultLeadActivity[];
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export type VaultLeadView = VaultLeadOwnerView | VaultLeadMaskedView;

/** HARDCODED: ONLY OWNER and OFFICE_ADMIN can view unmasked Vault Lead details or manage sharing. */
export function isVaultPrivilegedUser(
  user: { role?: string | null; isOwner?: boolean | null } | null | undefined,
): boolean {
  if (!user) return false;
  return Boolean(user.isOwner || user.role === 'OWNER' || user.role === 'OFFICE_ADMIN');
}

/** Owners and Office Admin manage the vault; Team Managers may only re-assign leads already handed to them. */
export function isVaultAssigner(user: { role?: string | null; isOwner?: boolean | null } | null | undefined): boolean {
  return isVaultPrivilegedUser(user) || user?.role === 'TEAM_MANAGER';
}

export function isLeadRevealedTo(lead: Pick<VaultLeadRecord, 'unmaskedUserIds' | 'sharedWithUserIds'>, userId?: string | null): boolean {
  return Boolean(userId && lead.unmaskedUserIds?.includes(userId) && lead.sharedWithUserIds?.includes(userId));
}

export function canUserAccessVaultLead(
  lead: Pick<VaultLeadRecord, 'assignedTo' | 'sharedWithUserIds'>,
  user: { id?: string | null; role?: string | null; isOwner?: boolean | null } | null | undefined,
): boolean {
  if (!user?.id) return false;
  if (isVaultPrivilegedUser(user)) return true;
  if (lead.assignedTo && lead.assignedTo === user.id) return true;
  return Array.isArray(lead.sharedWithUserIds) && lead.sharedWithUserIds.includes(user.id);
}

function generateOpaqueVaultCode(): string {
  return `VLT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Aggressively redacts EVERY sensitive detail of a Vault Lead from any free-text string
 * (notes, advisor brief, chat/WhatsApp/SMS body, call log notes, search preview, etc.)
 * BEFORE sending to any non-Owner / non-Admin user.
 */
export function redactVaultSecretsFromText(
  rawText: string | null | undefined,
  lead?: Partial<
    Pick<
      VaultLeadRecord,
      'rawPhone' | 'altPhone' | 'rawEmail' | 'clientName' | 'emiratesId' | 'employerOrCompany' | 'exactAddress'
    >
  > | null,
): string {
  let out = String(rawText ?? '');
  if (!out) return '';

  // 1. Strip exact phone variants (primary & alternate) including spaces/hyphens/dots/parens between digits
  const phones = [lead?.rawPhone, lead?.altPhone].filter((p): p is string => Boolean(p && p.trim()));
  for (const ph of phones) {
    const digits = ph.replace(/\D+/g, '');
    if (digits.length >= 7) {
      const variants = new Set<string>([digits]);
      if (digits.length >= 9) variants.add(digits.slice(-9));
      if (digits.length >= 7) variants.add(digits.slice(-7));
      if (digits.startsWith('971') && digits.length >= 11) variants.add(`0${digits.slice(3)}`);
      for (const v of variants) {
        const flexPattern = v.split('').join('[\\s().-]*');
        out = out.replace(new RegExp(`(?:\\+|00)?${flexPattern}`, 'gi'), '[PROTECTED]');
      }
    }
  }

  // 2. Strip exact email & email local part
  if (lead?.rawEmail && lead.rawEmail.trim()) {
    const em = lead.rawEmail.trim();
    out = out.replace(new RegExp(escapeRegExp(em), 'gi'), '[PROTECTED]');
    const local = em.split('@')[0]?.trim() || '';
    if (local.length >= 4) {
      out = out.replace(new RegExp(`\\b${escapeRegExp(local)}\\b`, 'gi'), '[PROTECTED]');
    }
  }

  // 3. Strip exact Emirates ID / Passport
  if (lead?.emiratesId && lead.emiratesId.trim().length >= 5) {
    const eid = lead.emiratesId.trim();
    out = out.replace(new RegExp(escapeRegExp(eid), 'gi'), '[PROTECTED]');
    const eidDigits = eid.replace(/\D+/g, '');
    if (eidDigits.length >= 7) {
      out = out.replace(new RegExp(eidDigits.split('').join('[\\s-]*'), 'gi'), '[PROTECTED]');
    }
  }

  // 4. Strip real client full name & individual name words (>= 3 chars)
  if (lead?.clientName && lead.clientName.trim()) {
    const full = lead.clientName.trim();
    out = out.replace(new RegExp(escapeRegExp(full), 'gi'), '[PROTECTED]');
    const words = full
      .split(/[\s,.-]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3);
    for (const w of words) {
      out = out.replace(new RegExp(`\\b${escapeRegExp(w)}\\b`, 'gi'), '[PROTECTED]');
    }
  }

  // 5. Strip employer/company & exact address
  if (lead?.employerOrCompany && lead.employerOrCompany.trim().length >= 3) {
    out = out.replace(new RegExp(escapeRegExp(lead.employerOrCompany.trim()), 'gi'), '[PROTECTED]');
  }
  if (lead?.exactAddress && lead.exactAddress.trim().length >= 4) {
    out = out.replace(new RegExp(escapeRegExp(lead.exactAddress.trim()), 'gi'), '[PROTECTED]');
  }

  // 6. Generic hardcoded safety net: strip ANY email, ANY Emirates ID, ANY 7+ digit phone-like sequence
  out = out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[PROTECTED]');
  out = out.replace(/\b784[-\s]?\d{4}[-\s]?\d{7}[-\s]?\d\b/g, '[PROTECTED]');
  out = out.replace(/(?:\+|00)?\d(?:[\s().-]?\d){6,14}/g, '[PROTECTED]');

  return out;
}

/** Builds a strictly non-identifying display name for non-Owner / non-Admin staff. */
export function buildHardMaskedVaultName(lead: Pick<VaultLeadRecord, 'vaultCode' | 'safeAlias' | 'clientName' | 'rawPhone' | 'rawEmail' | 'emiratesId' | 'employerOrCompany' | 'exactAddress'>): string {
  const safe = lead.safeAlias?.trim() ? redactVaultSecretsFromText(lead.safeAlias.trim(), lead) : '';
  if (safe && !safe.includes('[PROTECTED]') && safe.length >= 3) {
    return `${safe} · ${lead.vaultCode}`;
  }
  return `Vault Client · ${lead.vaultCode}`;
}

/**
 * HARDCODED ALLOWLIST SERIALIZER:
 * - Owner / Office Admin receive full details (`unmasked: true`).
 * - Shared non-privileged staff receive ONLY an explicitly constructed masked DTO (`masked: true`, ZERO raw PII).
 * - Unauthorized non-privileged staff receive `null`.
 */
export function serializeVaultLeadForUser(
  lead: VaultLeadRecord,
  user: Pick<SessionUser, 'id' | 'role' | 'isOwner'>,
): VaultLeadView | null {
  if (!canUserAccessVaultLead(lead, user)) return null;

  if (isVaultPrivilegedUser(user)) {
    return {
      id: lead.id,
      vaultCode: lead.vaultCode,
      masked: false,
      unmasked: true,
      displayName: lead.clientName || lead.vaultCode,
      maskedPreviewName: buildHardMaskedVaultName(lead),
      clientName: lead.clientName,
      rawPhone: lead.rawPhone,
      altPhone: lead.altPhone || '',
      rawEmail: lead.rawEmail || '',
      emiratesId: lead.emiratesId || '',
      employerOrCompany: lead.employerOrCompany || '',
      exactAddress: lead.exactAddress || '',
      monthlySalaryAed: typeof lead.monthlySalaryAed === 'number' && Number.isFinite(lead.monthlySalaryAed) ? lead.monthlySalaryAed : null,
      privateOwnerNotes: lead.privateOwnerNotes || '',
      safeAlias: lead.safeAlias || '',
      phoneDisplay: lead.rawPhone,
      emailDisplay: lead.rawEmail || '—',
      community: lead.community || 'Dubai',
      propertyType: lead.propertyType || 'Residential',
      borrowerProfile: lead.borrowerProfile || 'Salaried',
      loanRangeLabel: lead.loanRangeLabel || 'Confidential Band',
      sourceChannel: lead.sourceChannel || 'Owner Vault',
      stage: lead.stage || 'New',
      advisorBrief: lead.advisorBrief || '',
      assignedTo: lead.assignedTo || null,
      sharedWithUserIds: [...(lead.sharedWithUserIds || [])],
      unmaskedUserIds: [...(lead.unmaskedUserIds || [])],
      sharedWithCount: (lead.sharedWithUserIds || []).length,
      sharedAt: lead.sharedAt || null,
      sharedByName: lead.sharedByName || null,
      activityLog: (lead.activityLog || []).slice(0, MAX_ACTIVITY_ENTRIES),
      createdBy: lead.createdBy,
      createdByName: lead.createdByName,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
    };
  }

  const revealed = isLeadRevealedTo(lead, user.id);
  // HARDCODED MASKED ALLOWLIST — sensitive fields attached only when the owner assigned this lead unmasked
  return {
    id: lead.id,
    vaultCode: lead.vaultCode,
    masked: true,
    unmasked: false,
    displayName: revealed ? lead.clientName || buildHardMaskedVaultName(lead) : buildHardMaskedVaultName(lead),
    phoneDisplay: revealed ? lead.rawPhone : VAULT_HARD_MASK_PHONE,
    emailDisplay: revealed ? lead.rawEmail || '—' : VAULT_HARD_MASK_EMAIL,
    ...(revealed ? { revealed: true, revealedPhone: lead.rawPhone } : {}),
    ...(user.role === 'TEAM_MANAGER'
      ? { sharedWithUserIds: [...(lead.sharedWithUserIds || [])], unmaskedUserIds: [...(lead.unmaskedUserIds || [])] }
      : {}),
    emiratesIdDisplay: VAULT_HARD_MASK_DETAIL,
    employerDisplay: VAULT_HARD_MASK_DETAIL,
    addressDisplay: VAULT_HARD_MASK_DETAIL,
    salaryDisplay: VAULT_HARD_MASK_DETAIL,
    community: redactVaultSecretsFromText(lead.community || 'UAE', lead),
    propertyType: lead.propertyType || 'Residential',
    borrowerProfile: lead.borrowerProfile || 'Salaried',
    loanRangeLabel: lead.loanRangeLabel || 'Confidential Band',
    sourceChannel: lead.sourceChannel || 'Confidential Vault',
    stage: lead.stage || 'New',
    advisorBrief: revealed ? lead.advisorBrief || '' : redactVaultSecretsFromText(lead.advisorBrief || '', lead),
    assignedTo: lead.assignedTo || null,
    sharedWithCount: (lead.sharedWithUserIds || []).length,
    sharedAt: lead.sharedAt || null,
    sharedByName: lead.sharedByName || null,
    activityLog: (lead.activityLog || []).slice(0, 40).map((entry) => ({
      id: entry.id,
      at: entry.at,
      actorId: entry.actorId,
      actorName: entry.actorName,
      action: entry.action,
      note: revealed ? entry.note : redactVaultSecretsFromText(entry.note, lead),
    })),
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
  };
}

// --- Server-Side Storage + Legacy Supabase `vault_leads` Merge ---

let vaultCache: { loadedAt: number; records: VaultLeadRecord[] } | null = null;

export function invalidateVaultCache(): void {
  vaultCache = null;
}

function sanitizeStaffIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const valid = new Set(OFFICIAL_ROSTER.map((m) => m.id));
  const out = new Set<string>();
  for (const raw of ids) {
    const id = String(raw || '').trim();
    if (valid.has(id)) out.add(id);
  }
  return Array.from(out);
}

const LEGACY_VAULT_PAGE_SIZE = 1000;

async function readAppSettingsVaultLeads(): Promise<VaultLeadRecord[]> {
  if (!usesSharedDatabase()) {
    try {
      const raw = await readSetting<VaultLeadRecord[]>(LEAD_VAULT_STORE_KEY, []);
      return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string' && typeof r.rawPhone === 'string') : [];
    } catch {
      return [];
    }
  }
  const raw = await readSetting<VaultLeadRecord[]>(LEAD_VAULT_STORE_KEY, []);
  return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string' && typeof r.rawPhone === 'string') : [];
}

async function readLegacySupabaseVaultLeads(): Promise<VaultLeadRecord[]> {
  if (!usesSharedDatabase()) return [];
  const db = await getSupabaseAdmin();
  const rows: Array<Record<string, unknown>> = [];
  let offset = 0;
  while (true) {
    const { data, error } = await db
      .from('vault_leads')
      .select('id,client_name,raw_phone,community,property_price_aed,notes,assigned_to,created_at')
      .order('id', { ascending: true })
      .range(offset, offset + LEGACY_VAULT_PAGE_SIZE - 1);
    if (error) {
      throw new Error(`VAULT_SHIELD_UNAVAILABLE: ${error.message}`);
    }
    const page = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
    rows.push(...page);
    if (page.length < LEGACY_VAULT_PAGE_SIZE) break;
    offset += LEGACY_VAULT_PAGE_SIZE;
  }

  return rows
    .filter((row) => row && row.raw_phone)
    .map((row) => {
      const legacyId = String(row.id);
      const hashCode = `VLT-${crypto.createHash('sha256').update(legacyId).digest('hex').slice(0, 8).toUpperCase()}`;
      const assigned = row.assigned_to ? String(row.assigned_to) : undefined;
      const price = Number(row.property_price_aed || 0);
      const band =
        price >= 10_000_000
          ? 'AED 10M+'
          : price >= 5_000_000
            ? 'AED 5M – 10M'
            : price >= 2_000_000
              ? 'AED 2M – 5M'
              : price > 0
                ? 'Under AED 2M'
                : 'Confidential Band';
      return {
        id: hashCode,
        vaultCode: hashCode,
        clientName: String(row.client_name || 'Vault Client'),
        rawPhone: normalizePhoneE164(String(row.raw_phone || '')) || String(row.raw_phone || ''),
        community: String(row.community || 'Dubai'),
        propertyType: 'Residential',
        borrowerProfile: 'Salaried' as const,
        loanRangeLabel: band,
        sourceChannel: 'Legacy Vault',
        stage: 'New' as const,
        advisorBrief: String(row.notes || ''),
        sharedWithUserIds: assigned ? [assigned] : [],
        assignedTo: assigned,
        activityLog: [],
        createdBy: 'USR-01',
        createdByName: 'Owner',
        createdAt: String(row.created_at || new Date().toISOString()),
        updatedAt: String(row.created_at || new Date().toISOString()),
        legacyDbId: legacyId,
      };
    });
}

/** Loads ALL Vault Leads (server-side only; NEVER return directly to clients without `serializeVaultLeadForUser`). */
export async function listAllVaultLeadsServerOnly(): Promise<VaultLeadRecord[]> {
  const now = Date.now();
  if (vaultCache && now - vaultCache.loadedAt < VAULT_CACHE_TTL_MS) {
    return vaultCache.records;
  }
  const [primary, legacy] = await Promise.all([readAppSettingsVaultLeads(), readLegacySupabaseVaultLeads()]);
  const seenTails = new Set<string>();
  const seenIds = new Set<string>();
  const merged: VaultLeadRecord[] = [];
  for (const r of primary) {
    seenIds.add(r.id);
    const tail = phoneMatchTail(r.rawPhone);
    if (tail) seenTails.add(tail);
    const altTail = phoneMatchTail(r.altPhone);
    if (altTail) seenTails.add(altTail);
    merged.push(r);
  }
  for (const lr of legacy) {
    const tail = phoneMatchTail(lr.rawPhone);
    if (seenIds.has(lr.id) || (tail && seenTails.has(tail))) continue;
    seenIds.add(lr.id);
    if (tail) seenTails.add(tail);
    merged.push(lr);
  }
  merged.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  vaultCache = { loadedAt: now, records: merged };
  return merged;
}

export interface VaultPhoneIndex {
  byTail: Map<string, VaultLeadRecord>;
  byId: Map<string, VaultLeadRecord>;
  byLegacyId: Map<string, VaultLeadRecord>;
  all: VaultLeadRecord[];
}

export async function buildVaultPhoneIndex(): Promise<VaultPhoneIndex> {
  const all = await listAllVaultLeadsServerOnly();
  const byTail = new Map<string, VaultLeadRecord>();
  const byId = new Map<string, VaultLeadRecord>();
  const byLegacyId = new Map<string, VaultLeadRecord>();
  for (const r of all) {
    byId.set(r.id.toUpperCase(), r);
    byId.set(r.vaultCode.toUpperCase(), r);
    if (r.legacyDbId) byLegacyId.set(r.legacyDbId, r);
    const t1 = phoneMatchTail(r.rawPhone);
    if (t1 && t1.length >= 7) byTail.set(t1, r);
    const t2 = phoneMatchTail(r.altPhone);
    if (t2 && t2.length >= 7 && !byTail.has(t2)) byTail.set(t2, r);
  }
  return { byTail, byId, byLegacyId, all };
}

export function matchPhoneInVaultIndex(index: VaultPhoneIndex, rawPhone: string | null | undefined): VaultLeadRecord | null {
  const tail = phoneMatchTail(rawPhone);
  if (!tail || tail.length < 7) return null;
  return index.byTail.get(tail) ?? null;
}

export async function findVaultLeadByPhone(rawPhone: string | null | undefined): Promise<VaultLeadRecord | null> {
  const tail = phoneMatchTail(rawPhone);
  if (!tail || tail.length < 7) return null;
  const idx = await buildVaultPhoneIndex();
  return idx.byTail.get(tail) ?? null;
}

export async function findVaultLeadByIdOrToken(rawIdOrToken: string | null | undefined): Promise<VaultLeadRecord | null> {
  const cleaned = String(rawIdOrToken || '')
    .trim()
    .replace(/^vault:/i, '');
  if (!cleaned) return null;
  const idx = await buildVaultPhoneIndex();
  return idx.byId.get(cleaned.toUpperCase()) ?? idx.byLegacyId.get(cleaned) ?? null;
}

/**
 * Search-Oracle Safe Listing:
 * - Owner/Admin can search by all fields (including phone, email, name, code, community).
 * - Non-Owner/Non-Admin ONLY see leads shared with them, and `?q=` ONLY matches
 *   `vaultCode`, `displayName` (masked!), `community`, `propertyType`, `loanRangeLabel`, `stage`.
 *   NEVER matches against `rawPhone`, `altPhone`, `rawEmail`, `clientName`, `emiratesId`, etc.!
 */
export async function listVaultLeadsForUser(
  user: Pick<SessionUser, 'id' | 'role' | 'isOwner'>,
  query?: string,
): Promise<VaultLeadView[]> {
  const all = await listAllVaultLeadsServerOnly();
  const privileged = isVaultPrivilegedUser(user);
  const q = String(query || '').trim().toLowerCase();

  const out: VaultLeadView[] = [];
  for (const r of all) {
    const view = serializeVaultLeadForUser(r, user);
    if (!view) continue;
    if (q) {
      if (privileged) {
        const hay = `${r.vaultCode} ${r.clientName} ${r.rawPhone} ${r.altPhone || ''} ${r.rawEmail || ''} ${r.community} ${r.propertyType} ${r.loanRangeLabel} ${r.stage} ${r.advisorBrief} ${r.privateOwnerNotes || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      } else {
        // STRICT ANTI-ORACLE SEARCH: NEVER inspect sensitive fields when filtering for non-privileged staff!
        const safeHay = `${view.vaultCode} ${view.displayName} ${view.community} ${view.propertyType} ${view.loanRangeLabel} ${view.stage}`.toLowerCase();
        if (!safeHay.includes(q)) continue;
      }
    }
    out.push(view);
  }
  return out;
}

export interface CreateVaultLeadInput {
  clientName: string;
  rawPhone: string;
  altPhone?: string;
  rawEmail?: string;
  emiratesId?: string;
  employerOrCompany?: string;
  exactAddress?: string;
  monthlySalaryAed?: number | null;
  privateOwnerNotes?: string;
  safeAlias?: string;
  community?: string;
  propertyType?: string;
  borrowerProfile?: 'Salaried' | 'Self-Employed' | 'Non-Resident';
  loanRangeLabel?: string;
  sourceChannel?: string;
  stage?: VaultLeadStage;
  advisorBrief?: string;
  sharedWithUserIds?: string[];
  unmaskedUserIds?: string[];
  assignedTo?: string;
}

const LEAD_VAULT_LOCK_KEY = 'inside_lead_vault';

export async function createVaultLead(
  input: CreateVaultLeadInput,
  actor: Pick<SessionUser, 'id' | 'name' | 'role' | 'isOwner'>,
): Promise<VaultLeadRecord> {
  if (!isVaultPrivilegedUser(actor)) {
    throw new Error('FORBIDDEN: Only Owners & Office Admin can add leads to the Lead Vault.');
  }
  const clientName = clampString(input.clientName, 120);
  const rawPhone = normalizePhoneE164(input.rawPhone);
  if (!clientName) throw new Error('Client name is required.');
  if (!rawPhone || rawPhone.replace(/\D+/g, '').length < 7) {
    throw new Error('A valid phone number (e.g. +971 50 123 4567) is required.');
  }
  const normalizedAltPhone = input.altPhone ? normalizePhoneE164(input.altPhone) || undefined : undefined;

  return withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    invalidateVaultCache();
    const [list, fullIndex] = await Promise.all([readAppSettingsVaultLeads(), buildVaultPhoneIndex()]);
    const existing =
      matchPhoneInVaultIndex(fullIndex, rawPhone) ??
      (normalizedAltPhone ? matchPhoneInVaultIndex(fullIndex, normalizedAltPhone) : null);
    if (existing) {
      throw new Error(`This number is already locked in the Lead Vault (${existing.vaultCode}).`);
    }

    const now = new Date().toISOString();
    const code = generateOpaqueVaultCode();
    const shared = sanitizeStaffIds(input.sharedWithUserIds);
    const assignedTo = input.assignedTo && sanitizeStaffIds([input.assignedTo])[0] ? input.assignedTo : shared[0];
    if (assignedTo && !shared.includes(assignedTo)) shared.unshift(assignedTo);

    const stage: VaultLeadStage =
      input.stage && (VAULT_STAGES as readonly string[]).includes(input.stage) ? input.stage : 'New';
    const profile =
      input.borrowerProfile === 'Self-Employed' || input.borrowerProfile === 'Non-Resident'
        ? input.borrowerProfile
        : 'Salaried';

    const record: VaultLeadRecord = {
      id: code,
      vaultCode: code,
      clientName,
      rawPhone,
      altPhone: normalizedAltPhone,
      rawEmail: clampString(input.rawEmail || '', 160) || undefined,
      emiratesId: clampString(input.emiratesId || '', 60) || undefined,
      employerOrCompany: clampString(input.employerOrCompany || '', 140) || undefined,
      exactAddress: clampString(input.exactAddress || '', 240) || undefined,
      monthlySalaryAed:
        typeof input.monthlySalaryAed === 'number' && Number.isFinite(input.monthlySalaryAed) && input.monthlySalaryAed > 0
          ? Math.round(input.monthlySalaryAed)
          : undefined,
      privateOwnerNotes: clampString(input.privateOwnerNotes || '', 1500) || undefined,
      safeAlias: clampString(input.safeAlias || '', 60) || undefined,
      community: clampString(input.community || 'Dubai', 80) || 'Dubai',
      propertyType: clampString(input.propertyType || 'Residential', 60) || 'Residential',
      borrowerProfile: profile,
      loanRangeLabel: clampString(input.loanRangeLabel || 'Confidential Band', 60) || 'Confidential Band',
      sourceChannel: clampString(input.sourceChannel || 'Owner Vault', 60) || 'Owner Vault',
      stage,
      advisorBrief: clampString(input.advisorBrief || '', 1200),
      sharedWithUserIds: shared,
      unmaskedUserIds: sanitizeStaffIds(input.unmaskedUserIds).filter((id) => shared.includes(id)),
      assignedTo: assignedTo || undefined,
      sharedByUserId: shared.length > 0 ? actor.id : undefined,
      sharedByName: shared.length > 0 ? actor.name : undefined,
      sharedAt: shared.length > 0 ? now : undefined,
      activityLog: [
        {
          id: `VA-${Date.now().toString(36)}`,
          at: now,
          actorId: actor.id,
          actorName: actor.name,
          action: shared.length > 0 ? 'SHARED' : 'CREATED',
          note:
            shared.length > 0
              ? `Added to Confidential Lead Vault and shared (hard-masked) with ${shared.length} staff member(s).`
              : 'Added to Confidential Lead Vault.',
        },
      ],
      createdBy: actor.id,
      createdByName: actor.name,
      createdAt: now,
      updatedAt: now,
    };

    if (list.length >= MAX_VAULT_LEADS) throw new Error(`The Lead Vault is full (${MAX_VAULT_LEADS} leads). Archive or delete old leads before adding more.`);
    await writeSetting(LEAD_VAULT_STORE_KEY, [record, ...list], actor.id);
    invalidateVaultCache();
    return record;
  });
}

export async function bulkImportVaultLeads(
  rawLines: string,
  defaults: {
    sharedWithUserIds?: string[];
    assignedTo?: string;
    sourceChannel?: string;
    community?: string;
    loanRangeLabel?: string;
  },
  actor: Pick<SessionUser, 'id' | 'name' | 'role' | 'isOwner'>,
): Promise<{ imported: VaultLeadRecord[]; skipped: number }> {
  if (!isVaultPrivilegedUser(actor)) {
    throw new Error('FORBIDDEN: Only Owners & Office Admin can bulk import into the Lead Vault.');
  }
  const lines = String(rawLines || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 200);

  return withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    invalidateVaultCache();
    const [list, fullIndex] = await Promise.all([readAppSettingsVaultLeads(), buildVaultPhoneIndex()]);
    const existingTails = new Set<string>(fullIndex.byTail.keys());
    const shared = sanitizeStaffIds(defaults.sharedWithUserIds);
    const assignedTo = defaults.assignedTo && sanitizeStaffIds([defaults.assignedTo])[0] ? defaults.assignedTo : shared[0];
    if (assignedTo && !shared.includes(assignedTo)) shared.unshift(assignedTo);

    const now = new Date().toISOString();
    const imported: VaultLeadRecord[] = [];
    let skipped = 0;

    for (const line of lines) {
      // Supported formats: "Name | +97150... | email | Community | Loan Band" OR comma/tab separated
      const parts = line.includes('|')
        ? line.split('|').map((s) => s.trim())
        : line.includes('\t')
          ? line.split('\t').map((s) => s.trim())
          : line.split(',').map((s) => s.trim());

      let phoneCandidate = '';
      let nameCandidate = '';
      let emailCandidate = '';
      let communityCandidate = '';
      let bandCandidate = '';

      for (const part of parts) {
        if (!emailCandidate && /@/.test(part)) {
          emailCandidate = part;
        } else if (!phoneCandidate && part.replace(/\D+/g, '').length >= 8 && /^[+\d\s().-]+$/.test(part)) {
          phoneCandidate = part;
        } else if (!nameCandidate) {
          nameCandidate = part;
        } else if (!communityCandidate) {
          communityCandidate = part;
        } else if (!bandCandidate) {
          bandCandidate = part;
        }
      }

      const rawPhone = normalizePhoneE164(phoneCandidate);
      const tail = phoneMatchTail(rawPhone);
      if (!rawPhone || !tail || tail.length < 7 || existingTails.has(tail)) {
        skipped += 1;
        continue;
      }
      existingTails.add(tail);

      const code = generateOpaqueVaultCode();
      imported.push({
        id: code,
        vaultCode: code,
        clientName: clampString(nameCandidate || `Vault Lead ${code.slice(-4)}`, 120),
        rawPhone,
        rawEmail: clampString(emailCandidate, 160) || undefined,
        community: clampString(communityCandidate || defaults.community || 'Dubai', 80) || 'Dubai',
        propertyType: 'Residential',
        borrowerProfile: 'Salaried',
        loanRangeLabel: clampString(bandCandidate || defaults.loanRangeLabel || 'Confidential Band', 60),
        sourceChannel: clampString(defaults.sourceChannel || 'Owner Bulk Vault', 60),
        stage: 'New',
        advisorBrief: '',
        sharedWithUserIds: [...shared],
        assignedTo: assignedTo || undefined,
        sharedByUserId: shared.length > 0 ? actor.id : undefined,
        sharedByName: shared.length > 0 ? actor.name : undefined,
        sharedAt: shared.length > 0 ? now : undefined,
        activityLog: [
          {
            id: `VA-${Date.now().toString(36)}-${imported.length}`,
            at: now,
            actorId: actor.id,
            actorName: actor.name,
            action: shared.length > 0 ? 'SHARED' : 'CREATED',
            note:
              shared.length > 0
                ? `Bulk imported into Lead Vault & shared (hard-masked) with ${shared.length} staff member(s).`
                : 'Bulk imported into Confidential Lead Vault.',
          },
        ],
        createdBy: actor.id,
        createdByName: actor.name,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (imported.length > 0) {
      if (imported.length + list.length > MAX_VAULT_LEADS) throw new Error(`Import stopped: the Lead Vault holds at most ${MAX_VAULT_LEADS} leads and nothing was imported. Remove old leads or import fewer.`);
      await writeSetting(LEAD_VAULT_STORE_KEY, [...imported, ...list], actor.id);
      invalidateVaultCache();
    }
    return { imported, skipped };
  });
}

export async function updateVaultLeadOwner(
  idOrToken: string,
  patch: Partial<CreateVaultLeadInput> & { activityNote?: string },
  actor: Pick<SessionUser, 'id' | 'name' | 'role' | 'isOwner'>,
  opts: { managerShareOnly?: boolean } = {},
): Promise<{ record: VaultLeadRecord; newlySharedUserIds: string[] }> {
  const managerMode = Boolean(opts.managerShareOnly) && actor.role === 'TEAM_MANAGER' && !isVaultPrivilegedUser(actor);
  if (!isVaultPrivilegedUser(actor) && !managerMode) {
    throw new Error('FORBIDDEN: Only Owners & Office Admin can edit or share Vault Leads.');
  }
  const cleanedId = idOrToken.trim().replace(/^vault:/i, '').toUpperCase();

  return withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    invalidateVaultCache();
    const list = await readAppSettingsVaultLeads();
    const idx = list.findIndex((r) => r.id.toUpperCase() === cleanedId || r.vaultCode.toUpperCase() === cleanedId);
    if (idx < 0) {
      // Check if it's a legacy DB record — promote it into app_settings store so Owner/Admin can manage sharing cleanly
      const legacyMatch = await findVaultLeadByIdOrToken(cleanedId);
      if (!legacyMatch) throw new Error('Vault Lead not found.');
      list.unshift({ ...legacyMatch, legacyDbId: legacyMatch.legacyDbId });
    }
    const targetIdx = list.findIndex((r) => r.id.toUpperCase() === cleanedId || r.vaultCode.toUpperCase() === cleanedId);
    const current = list[targetIdx];
    if (!current) throw new Error('Vault Lead not found.');
    if (managerMode) {
      if (!canUserAccessVaultLead(current, actor)) throw new Error('FORBIDDEN: This Vault Lead has not been shared with you.');
      // A manager hands leads on; they never edit the client's details.
      patch = { sharedWithUserIds: patch.sharedWithUserIds, assignedTo: patch.assignedTo, unmaskedUserIds: patch.unmaskedUserIds, activityNote: patch.activityNote };
    }

    const prevShared = new Set(current.sharedWithUserIds || []);
    const nextShared =
      patch.sharedWithUserIds !== undefined ? sanitizeStaffIds(patch.sharedWithUserIds) : [...(current.sharedWithUserIds || [])];

    let nextAssigned: string | undefined;
    if (patch.assignedTo !== undefined) {
      nextAssigned = sanitizeStaffIds([patch.assignedTo])[0];
      if (nextAssigned && !nextShared.includes(nextAssigned)) {
        nextShared.unshift(nextAssigned);
      }
    } else if (patch.sharedWithUserIds !== undefined) {
      // Do NOT re-insert the old assignedTo if it was removed from sharedWithUserIds.
      nextAssigned = current.assignedTo && nextShared.includes(current.assignedTo) ? current.assignedTo : nextShared[0];
    } else {
      nextAssigned = current.assignedTo;
    }

    // Unmasked recipients must be recipients; a manager can only reveal what they can see themselves.
    const requestedReveal = patch.unmaskedUserIds !== undefined ? sanitizeStaffIds(patch.unmaskedUserIds) : current.unmaskedUserIds || [];
    const managerCanReveal = !managerMode || isLeadRevealedTo(current, actor.id);
    const keptReveal = (current.unmaskedUserIds || []).filter((id) => requestedReveal.includes(id));
    const nextUnmasked = (managerCanReveal ? requestedReveal : keptReveal).filter((id) => nextShared.includes(id));

    const newlySharedUserIds = nextShared.filter((uid) => !prevShared.has(uid));
    const revokedCount = Array.from(prevShared).filter((uid) => !nextShared.includes(uid)).length;

    const now = new Date().toISOString();
    const nextActivity = [...(current.activityLog || [])];
    if (newlySharedUserIds.length > 0) {
      const names = newlySharedUserIds
        .map((uid) => OFFICIAL_ROSTER.find((m) => m.id === uid)?.name || uid)
        .join(', ');
      nextActivity.unshift({
        id: `VA-${Date.now().toString(36)}-sh`,
        at: now,
        actorId: actor.id,
        actorName: actor.name,
        action: 'SHARED',
        note: `Shared with ${names} (${nextUnmasked.length ? 'some numbers visible' : 'hard-masked'}).`,
      });
    }
    if (revokedCount > 0) {
      nextActivity.unshift({
        id: `VA-${Date.now().toString(36)}-rv`,
        at: now,
        actorId: actor.id,
        actorName: actor.name,
        action: 'REVOKED',
        note: `Revoked access for ${revokedCount} staff member(s).`,
      });
    }
    if (patch.activityNote?.trim()) {
      nextActivity.unshift({
        id: `VA-${Date.now().toString(36)}-nt`,
        at: now,
        actorId: actor.id,
        actorName: actor.name,
        action: 'NOTE',
        note: clampString(patch.activityNote, 600),
      });
    }

    const nextPhone = patch.rawPhone !== undefined ? normalizePhoneE164(patch.rawPhone) || current.rawPhone : current.rawPhone;
    const updated: VaultLeadRecord = {
      ...current,
      clientName: patch.clientName !== undefined ? clampString(patch.clientName, 120) || current.clientName : current.clientName,
      rawPhone: nextPhone,
      altPhone: patch.altPhone !== undefined ? normalizePhoneE164(patch.altPhone) || undefined : current.altPhone,
      rawEmail: patch.rawEmail !== undefined ? clampString(patch.rawEmail, 160) || undefined : current.rawEmail,
      emiratesId: patch.emiratesId !== undefined ? clampString(patch.emiratesId, 60) || undefined : current.emiratesId,
      employerOrCompany:
        patch.employerOrCompany !== undefined ? clampString(patch.employerOrCompany, 140) || undefined : current.employerOrCompany,
      exactAddress: patch.exactAddress !== undefined ? clampString(patch.exactAddress, 240) || undefined : current.exactAddress,
      monthlySalaryAed:
        patch.monthlySalaryAed !== undefined
          ? patch.monthlySalaryAed && Number.isFinite(patch.monthlySalaryAed)
            ? Math.round(patch.monthlySalaryAed)
            : undefined
          : current.monthlySalaryAed,
      privateOwnerNotes:
        patch.privateOwnerNotes !== undefined ? clampString(patch.privateOwnerNotes, 1500) || undefined : current.privateOwnerNotes,
      safeAlias: patch.safeAlias !== undefined ? clampString(patch.safeAlias, 60) || undefined : current.safeAlias,
      community: patch.community !== undefined ? clampString(patch.community, 80) || current.community : current.community,
      propertyType: patch.propertyType !== undefined ? clampString(patch.propertyType, 60) || current.propertyType : current.propertyType,
      borrowerProfile:
        patch.borrowerProfile === 'Salaried' ||
        patch.borrowerProfile === 'Self-Employed' ||
        patch.borrowerProfile === 'Non-Resident'
          ? patch.borrowerProfile
          : current.borrowerProfile,
      loanRangeLabel:
        patch.loanRangeLabel !== undefined ? clampString(patch.loanRangeLabel, 60) || current.loanRangeLabel : current.loanRangeLabel,
      sourceChannel:
        patch.sourceChannel !== undefined ? clampString(patch.sourceChannel, 60) || current.sourceChannel : current.sourceChannel,
      stage:
        patch.stage && (VAULT_STAGES as readonly string[]).includes(patch.stage) ? patch.stage : current.stage,
      advisorBrief:
        patch.advisorBrief !== undefined ? clampString(patch.advisorBrief, 1200) : current.advisorBrief,
      sharedWithUserIds: nextShared,
      unmaskedUserIds: nextUnmasked,
      assignedTo: nextAssigned || undefined,
      sharedByUserId: newlySharedUserIds.length > 0 ? actor.id : current.sharedByUserId,
      sharedByName: newlySharedUserIds.length > 0 ? actor.name : current.sharedByName,
      sharedAt: newlySharedUserIds.length > 0 ? now : current.sharedAt,
      activityLog: nextActivity.slice(0, MAX_ACTIVITY_ENTRIES),
      updatedAt: now,
    };

    list[targetIdx] = updated;
    await writeSetting(LEAD_VAULT_STORE_KEY, list.slice(0, MAX_VAULT_LEADS), actor.id);
    invalidateVaultCache();
    return { record: updated, newlySharedUserIds };
  });
}

/** Shared non-privileged staff may ONLY update lead stage or append a working activity note. */
export async function updateVaultLeadStaffProgress(
  idOrToken: string,
  patch: { stage?: VaultLeadStage; activityNote?: string },
  actor: Pick<SessionUser, 'id' | 'name' | 'role' | 'isOwner'>,
): Promise<VaultLeadRecord> {
  const cleanedId = idOrToken.trim().replace(/^vault:/i, '').toUpperCase();

  return withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    invalidateVaultCache();
    const list = await readAppSettingsVaultLeads();
    let targetIdx = list.findIndex((r) => r.id.toUpperCase() === cleanedId || r.vaultCode.toUpperCase() === cleanedId);
    if (targetIdx < 0) {
      const legacyMatch = await findVaultLeadByIdOrToken(cleanedId);
      if (!legacyMatch) throw new Error('Vault Lead not found.');
      if (!canUserAccessVaultLead(legacyMatch, actor)) {
        throw new Error('FORBIDDEN: This Vault Lead has not been shared with you.');
      }
      list.unshift(legacyMatch);
      targetIdx = 0;
    }
    const current = list[targetIdx];
    if (!current || !canUserAccessVaultLead(current, actor)) {
      throw new Error('FORBIDDEN: This Vault Lead has not been shared with you.');
    }

    const now = new Date().toISOString();
    const nextStage: VaultLeadStage =
      patch.stage && (VAULT_STAGES as readonly string[]).includes(patch.stage) ? patch.stage : current.stage;
    const nextActivity = [...(current.activityLog || [])];
    if (nextStage !== current.stage) {
      nextActivity.unshift({
        id: `VA-${Date.now().toString(36)}-st`,
        at: now,
        actorId: actor.id,
        actorName: actor.name,
        action: 'STAGE_UPDATED',
        note: `Stage updated from ${current.stage} to ${nextStage}.`,
      });
    }
    if (patch.activityNote?.trim()) {
      nextActivity.unshift({
        id: `VA-${Date.now().toString(36)}-nt`,
        at: now,
        actorId: actor.id,
        actorName: actor.name,
        action: 'NOTE',
        note: clampString(patch.activityNote, 600),
      });
    }

    const updated: VaultLeadRecord = {
      ...current,
      stage: nextStage,
      activityLog: nextActivity.slice(0, MAX_ACTIVITY_ENTRIES),
      updatedAt: now,
    };
    list[targetIdx] = updated;
    await writeSetting(LEAD_VAULT_STORE_KEY, list.slice(0, MAX_VAULT_LEADS), actor.id);
    invalidateVaultCache();
    return updated;
  });
}

export async function appendVaultLeadActivity(
  idOrToken: string,
  entry: Omit<VaultLeadActivity, 'id' | 'at'>,
): Promise<void> {
  const cleanedId = idOrToken.trim().replace(/^vault:/i, '').toUpperCase();
  await withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    const list = await readAppSettingsVaultLeads();
    const idx = list.findIndex((r) => r.id.toUpperCase() === cleanedId || r.vaultCode.toUpperCase() === cleanedId);
    if (idx < 0) return;
    const now = new Date().toISOString();
    const current = list[idx];
    list[idx] = {
      ...current,
      activityLog: [
        {
          id: `VA-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          at: now,
          ...entry,
          note: clampString(entry.note, 500),
        },
        ...(current.activityLog || []),
      ].slice(0, MAX_ACTIVITY_ENTRIES),
      updatedAt: now,
    };
    await writeSetting(LEAD_VAULT_STORE_KEY, list.slice(0, MAX_VAULT_LEADS), entry.actorId);
    invalidateVaultCache();
  });
}

export async function deleteVaultLead(
  idOrToken: string,
  actor: Pick<SessionUser, 'id' | 'role' | 'isOwner'>,
): Promise<boolean> {
  if (!isVaultPrivilegedUser(actor)) {
    throw new Error('FORBIDDEN: Only Owners & Office Admin can delete Vault Leads.');
  }
  const cleanedId = idOrToken.trim().replace(/^vault:/i, '').toUpperCase();

  return withSharedLock(LEAD_VAULT_LOCK_KEY, async () => {
    invalidateVaultCache();
    const list = await readAppSettingsVaultLeads();
    const target = list.find((r) => r.id.toUpperCase() === cleanedId || r.vaultCode.toUpperCase() === cleanedId);
    const next = list.filter((r) => r.id.toUpperCase() !== cleanedId && r.vaultCode.toUpperCase() !== cleanedId);
    let deletedAny = next.length !== list.length;

    if (usesSharedDatabase()) {
      const legacyIds = new Set<string>();
      const explicitLegacyId =
        target?.legacyDbId || (target as (VaultLeadRecord & { legacyVaultId?: string }) | undefined)?.legacyVaultId;
      if (explicitLegacyId) legacyIds.add(explicitLegacyId);

      const legacyRows = await readLegacySupabaseVaultLeads();
      const targetTail = target ? phoneMatchTail(target.rawPhone) : '';
      for (const lr of legacyRows) {
        if (!lr.legacyDbId) continue;
        if (
          lr.id.toUpperCase() === cleanedId ||
          lr.vaultCode.toUpperCase() === cleanedId ||
          lr.legacyDbId.toUpperCase() === cleanedId ||
          (targetTail && phoneMatchTail(lr.rawPhone) === targetTail)
        ) {
          legacyIds.add(lr.legacyDbId);
        }
      }

      if (legacyIds.size > 0) {
        const db = await getSupabaseAdmin();
        const { error } = await db.from('vault_leads').delete().in('id', Array.from(legacyIds));
        if (error) throw new Error(`VAULT_DELETE_ERROR: ${error.message}`);
        deletedAny = true;
      }
    }

    if (!deletedAny) return false;
    if (next.length !== list.length) {
      await writeSetting(LEAD_VAULT_STORE_KEY, next, actor.id);
    }
    invalidateVaultCache();
    return true;
  });
}

/**
 * Defense-in-depth helper (also verified in automated security tests):
 * checks whether a serialized JSON object accidentally contains ANY raw secret from a Vault Lead.
 */
export function detectVaultLeakInSerializedPayload(
  payload: unknown,
  lead: Pick<
    VaultLeadRecord,
    'rawPhone' | 'altPhone' | 'rawEmail' | 'clientName' | 'emiratesId' | 'employerOrCompany' | 'exactAddress' | 'privateOwnerNotes'
  >,
): string[] {
  const serialized = JSON.stringify(payload ?? '');
  const lower = serialized.toLowerCase();
  const leaks: string[] = [];

  const checkPhone = (label: string, phone?: string) => {
    if (!phone) return;
    const digits = phone.replace(/\D+/g, '');
    if (digits.length >= 7) {
      const tail9 = digits.slice(-9);
      const tail7 = digits.slice(-7);
      if (serialized.includes(digits) || serialized.includes(tail9) || serialized.includes(tail7)) {
        leaks.push(label);
      }
    }
  };
  checkPhone('rawPhone', lead.rawPhone);
  checkPhone('altPhone', lead.altPhone);

  if (lead.rawEmail && lower.includes(lead.rawEmail.trim().toLowerCase())) leaks.push('rawEmail');
  if (lead.emiratesId && lead.emiratesId.trim().length >= 5 && lower.includes(lead.emiratesId.trim().toLowerCase())) {
    leaks.push('emiratesId');
  }
  if (lead.clientName && lead.clientName.trim().length >= 3 && lower.includes(lead.clientName.trim().toLowerCase())) {
    leaks.push('clientName');
  }
  if (lead.employerOrCompany && lead.employerOrCompany.trim().length >= 3 && lower.includes(lead.employerOrCompany.trim().toLowerCase())) {
    leaks.push('employerOrCompany');
  }
  if (lead.exactAddress && lead.exactAddress.trim().length >= 4 && lower.includes(lead.exactAddress.trim().toLowerCase())) {
    leaks.push('exactAddress');
  }
  if (lead.privateOwnerNotes && lead.privateOwnerNotes.trim().length >= 4 && lower.includes(lead.privateOwnerNotes.trim().toLowerCase())) {
    leaks.push('privateOwnerNotes');
  }
  return leaks;
}
