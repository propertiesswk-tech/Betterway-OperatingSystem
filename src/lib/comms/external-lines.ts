import crypto from 'node:crypto';
import type { SessionUser } from '@/lib/domain/types';
import { readSetting, withSharedLock, writeSetting } from '@/lib/office/store';
import { broadcastLive } from '@/lib/live/broadcast';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { matchPhoneInBetterwayCrm, normalizePhoneE164 } from '@/lib/zadarma/store';
import {
  buildHardMaskedVaultName,
  canUserAccessVaultLead,
  findVaultLeadByPhone,
  isVaultPrivilegedUser,
  matchPhoneInVaultIndex,
  redactVaultSecretsFromText,
  VAULT_HARD_MASK_PHONE,
  type VaultLeadRecord,
  type VaultPhoneIndex,
} from '@/lib/vault/lead-vault';

/**
 * Unified External Lines Conversation Engine.
 *
 * Groups all external communication for a contact (by normalized E.164 phone number)
 * into a single WhatsApp-style conversation timeline:
 *  - WHATSAPP (2-way WhatsApp Business Cloud API + webhook intake)
 *  - PBX_CALL (Inbound, Outbound & Missed Cloud PBX calls with inline recording reference)
 *  - PBX_SMS (2-way Cloud PBX SMS)
 *  - INTERNAL_NOTE (Private advisor whisper notes — never sent externally)
 *
 * HARDCODED LEAD VAULT SHIELD:
 *  - Broadcasts NEVER contain phone digits in channel names or payloads.
 *  - Vault Lead threads are restricted to Owner/Office Admin + explicitly shared staff.
 *  - For non-privileged staff, `serializeExternalSummaryForUser` and `serializeExternalDetailForUser`
 *    hardcode `phoneKey: 'vault:<vaultId>'`, `phoneE164: '••••••••••••'`, masked Vault Alias,
 *    and scrub ALL PII from message bodies & previews.
 */

const INDEX_KEY = 'inside:ext_threads_index';
const threadKey = (phoneKey: string) => `inside:ext_thread:${phoneKey}`;
const MAX_THREADS = 1500;
const MAX_MESSAGES_PER_THREAD = 1000;

export type ExternalLineChannel = 'WHATSAPP' | 'PBX_CALL' | 'PBX_SMS' | 'INTERNAL_NOTE';

export function normalizeExternalChannel(raw: string): ExternalLineChannel {
  const up = String(raw || '').toUpperCase();
  if (up === 'ZADARMA_CALL' || up === 'PBX_CALL') return 'PBX_CALL';
  if (up === 'ZADARMA_SMS' || up === 'PBX_SMS') return 'PBX_SMS';
  if (up === 'INTERNAL_NOTE') return 'INTERNAL_NOTE';
  return 'WHATSAPP';
}

export interface ExternalLineMessage {
  id: string;
  channel: ExternalLineChannel;
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL';
  body: string;
  senderName: string;
  senderUserId?: string;
  externalId?: string;
  status?: 'sent' | 'delivered' | 'read' | 'failed' | 'queued' | 'missed' | 'answered';
  createdAt: string;
  callMeta?: {
    pbxCallId?: string;
    callIdWithRec?: string;
    extension?: string;
    durationSec?: number;
    disposition?: string;
    calledDid?: string;
    hasRecording?: boolean;
  };
}

export interface ExternalThreadSummary {
  phoneKey: string;
  phoneE164: string;
  displayName: string;
  channelsUsed: ExternalLineChannel[];
  lastChannel: ExternalLineChannel;
  lastMessageAt: string;
  lastMessagePreview: string;
  unreadCount: number;
  assignedUserId?: string;
  leadId?: string;
  caseRef?: string;
  vaultId?: string;
  vaultLocked?: boolean;
  status: 'OPEN' | 'FOLLOW_UP' | 'CLOSED';
  pinned?: boolean;
  createdAt: string;
}

export interface ExternalThreadDetail extends ExternalThreadSummary {
  messages: ExternalLineMessage[];
}

export function phoneToThreadKey(rawPhone: string): { phoneKey: string; phoneE164: string } {
  const e164 = normalizePhoneE164(rawPhone);
  const key = e164.replace(/[^0-9A-Za-z]/g, '').slice(0, 28) || 'unknown';
  return { phoneKey: key, phoneE164: e164 || rawPhone.trim() };
}

function scrubVendorText(text: string): string {
  return String(text || '').replace(/zadarma/gi, 'Cloud PBX');
}

function normalizeSummaryChannels(s: ExternalThreadSummary): ExternalThreadSummary {
  const chans = Array.from(new Set((s.channelsUsed || []).map((c) => normalizeExternalChannel(c))));
  return {
    ...s,
    channelsUsed: chans,
    lastChannel: normalizeExternalChannel(s.lastChannel),
    lastMessagePreview: scrubVendorText(s.lastMessagePreview),
  };
}

function normalizeMessageRecord(m: ExternalLineMessage): ExternalLineMessage {
  return {
    ...m,
    channel: normalizeExternalChannel(m.channel),
    body: scrubVendorText(m.body),
  };
}

export async function listExternalThreads(): Promise<ExternalThreadSummary[]> {
  const raw = await readSetting<ExternalThreadSummary[]>(INDEX_KEY, []).catch(() => []);
  const list = (Array.isArray(raw) ? raw : []).map(normalizeSummaryChannels);
  return [...list].sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
}

export async function getExternalThread(phoneOrKey: string): Promise<ExternalThreadDetail | null> {
  const { phoneKey } = phoneToThreadKey(phoneOrKey);
  const detail = await readSetting<ExternalThreadDetail | null>(threadKey(phoneKey), null).catch(() => null);
  if (!detail) return null;
  return {
    ...normalizeSummaryChannels(detail),
    messages: (detail.messages || []).map(normalizeMessageRecord),
  };
}

/**
 * HARDCODED LEAD VAULT SERIALIZER FOR EXTERNAL LINE SUMMARIES:
 * - If thread phone belongs to a Vault Lead:
 *    - Owner/Office Admin see full details + `vaultId` + `vaultLocked: true`.
 *    - Unshared non-privileged staff receive `null` (completely hidden!).
 *    - Shared non-privileged staff receive ONLY opaque `phoneKey: 'vault:<id>'`,
 *      `phoneE164: '••••••••••••'`, masked Vault Alias, and PII-redacted preview.
 */
export function serializeExternalSummaryForUser(
  summary: ExternalThreadSummary,
  user: Pick<SessionUser, 'id' | 'role' | 'isOwner'>,
  vaultIndex: VaultPhoneIndex,
): ExternalThreadSummary | null {
  const norm = normalizeSummaryChannels(summary);
  const vaultMatch: VaultLeadRecord | null =
    (norm.vaultId ? vaultIndex.byId.get(norm.vaultId.toUpperCase()) ?? null : null) ||
    matchPhoneInVaultIndex(vaultIndex, norm.phoneE164) ||
    matchPhoneInVaultIndex(vaultIndex, norm.phoneKey);

  if (!vaultMatch) return norm;

  if (isVaultPrivilegedUser(user)) {
    return {
      ...norm,
      vaultId: vaultMatch.id,
      vaultLocked: true,
    };
  }

  if (!canUserAccessVaultLead(vaultMatch, user)) {
    return null;
  }

  // HARDCODED MASKED ALLOWLIST — ZERO RAW DIGITS OR PII
  return {
    phoneKey: `vault:${vaultMatch.id}`,
    phoneE164: VAULT_HARD_MASK_PHONE,
    displayName: buildHardMaskedVaultName(vaultMatch),
    channelsUsed: norm.channelsUsed,
    lastChannel: norm.lastChannel,
    lastMessageAt: norm.lastMessageAt,
    lastMessagePreview: redactVaultSecretsFromText(norm.lastMessagePreview, vaultMatch),
    unreadCount: norm.unreadCount,
    assignedUserId: vaultMatch.assignedTo,
    caseRef: vaultMatch.vaultCode,
    vaultId: vaultMatch.id,
    vaultLocked: true,
    status: norm.status,
    pinned: norm.pinned,
    createdAt: norm.createdAt,
  };
}

export function serializeExternalDetailForUser(
  detail: ExternalThreadDetail,
  user: Pick<SessionUser, 'id' | 'role' | 'isOwner'>,
  vaultIndex: VaultPhoneIndex,
): ExternalThreadDetail | null {
  const safeSummary = serializeExternalSummaryForUser(detail, user, vaultIndex);
  if (!safeSummary) return null;

  const vaultMatch: VaultLeadRecord | null =
    (safeSummary.vaultId ? vaultIndex.byId.get(safeSummary.vaultId.toUpperCase()) ?? null : null) ||
    matchPhoneInVaultIndex(vaultIndex, detail.phoneE164);

  const normalizedMessages = (detail.messages || []).map(normalizeMessageRecord);

  if (!vaultMatch || isVaultPrivilegedUser(user)) {
    return {
      ...safeSummary,
      messages: normalizedMessages,
    };
  }

  // HARDCODED MASKED MESSAGE TIMELINE FOR SHARED STAFF
  return {
    ...safeSummary,
    messages: normalizedMessages.map((m) => ({
      id: m.id,
      channel: m.channel,
      direction: m.direction,
      body: redactVaultSecretsFromText(m.body, vaultMatch),
      senderName: m.direction === 'INBOUND' ? buildHardMaskedVaultName(vaultMatch) : m.senderName,
      senderUserId: m.senderUserId,
      status: m.status,
      createdAt: m.createdAt,
      callMeta: m.callMeta
        ? {
            pbxCallId: m.callMeta.pbxCallId,
            callIdWithRec: m.callMeta.callIdWithRec,
            extension: m.callMeta.extension,
            durationSec: m.callMeta.durationSec,
            disposition: m.callMeta.disposition,
            hasRecording: m.callMeta.hasRecording,
          }
        : undefined,
    })),
  };
}

async function saveExternalThread(detail: ExternalThreadDetail, actorId: string): Promise<ExternalThreadDetail> {
  const normalized: ExternalThreadDetail = {
    ...normalizeSummaryChannels(detail),
    messages: (detail.messages || []).map(normalizeMessageRecord),
  };
  await writeSetting(threadKey(normalized.phoneKey), normalized, actorId);
  await withSharedLock('ext_lines_index', async () => {
    const index = await listExternalThreads();
    const summary: ExternalThreadSummary = {
      phoneKey: normalized.phoneKey,
      phoneE164: normalized.phoneE164,
      displayName: normalized.displayName,
      channelsUsed: normalized.channelsUsed,
      lastChannel: normalized.lastChannel,
      lastMessageAt: normalized.lastMessageAt,
      lastMessagePreview: normalized.lastMessagePreview,
      unreadCount: normalized.unreadCount,
      assignedUserId: normalized.assignedUserId,
      leadId: normalized.leadId,
      caseRef: normalized.caseRef,
      vaultId: normalized.vaultId,
      vaultLocked: normalized.vaultLocked,
      status: normalized.status,
      pinned: normalized.pinned,
      createdAt: normalized.createdAt,
    };
    const nextIndex = [summary, ...index.filter((t) => t.phoneKey !== normalized.phoneKey)].slice(0, MAX_THREADS);
    await writeSetting(INDEX_KEY, nextIndex, actorId);
  });
  return normalized;
}

/**
 * Broadcasts a live external-lines update WITHOUT EVER leaking phone digits in Realtime payloads.
 * If the contact is a Vault Lead, restricts broadcast recipients strictly to Owners, Office Admin,
 * and explicitly shared staff members.
 */
export async function broadcastExternalLineUpdate(phoneOrKey: string, assignedUserId?: string): Promise<void> {
  try {
    const db = await getSupabaseAdmin();
    const { data: users } = await db.from('users').select('id,role').eq('active', true);
    const activeUsers = (users ?? []) as Array<{ id: string; role: string }>;

    let vaultMatch: VaultLeadRecord | null = null;
    try {
      vaultMatch = await findVaultLeadByPhone(phoneOrKey);
    } catch {
      // Fail closed on Vault lookup failure: notify only privileged Owners/Office Admin.
      const privilegedIds = activeUsers
        .filter((u) => u.role === 'OWNER' || u.role === 'OFFICE_ADMIN')
        .map((u) => u.id);
      await broadcastLive(privilegedIds, 'data', { areas: 'external_lines,lead_vault' });
      return;
    }

    let ids: string[];
    if (vaultMatch) {
      const privilegedIds = activeUsers
        .filter((u) => u.role === 'OWNER' || u.role === 'OFFICE_ADMIN')
        .map((u) => u.id);
      ids = Array.from(
        new Set([
          ...privilegedIds,
          ...(vaultMatch.sharedWithUserIds || []),
          ...(vaultMatch.assignedTo ? [vaultMatch.assignedTo] : []),
        ]),
      );
    } else {
      ids = activeUsers.map((u) => u.id);
      if (assignedUserId && !ids.includes(assignedUserId)) ids.push(assignedUserId);
    }

    // NEVER include phoneKey / phone digits in broadcast payload!
    await broadcastLive(ids, 'data', { areas: 'external_lines,lead_vault' });
  } catch {
    /* best-effort live ping */
  }
}

export async function appendExternalLineMessage(input: {
  phone: string;
  contactName?: string;
  channel: ExternalLineChannel | 'ZADARMA_CALL' | 'ZADARMA_SMS';
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL';
  body: string;
  senderName: string;
  senderUserId?: string;
  externalId?: string;
  status?: ExternalLineMessage['status'];
  createdAt?: string;
  leadId?: string;
  caseRef?: string;
  vaultId?: string;
  assignedUserId?: string;
  callMeta?: ExternalLineMessage['callMeta'];
  actorId?: string;
}): Promise<{ thread: ExternalThreadDetail; message: ExternalLineMessage; deduplicated: boolean }> {
  const { phoneKey, phoneE164 } = phoneToThreadKey(input.phone);
  const result = await withSharedLock(`ext_thread:${phoneKey}`, async () => {
    const existing = await getExternalThread(phoneKey);
    const nowIso = input.createdAt || new Date().toISOString();
    const normChannel = normalizeExternalChannel(input.channel);

    if (existing && input.externalId) {
      const dup = existing.messages.find((m) => m.externalId && m.externalId === input.externalId);
      if (dup) {
        return { thread: existing, message: dup, deduplicated: true };
      }
    }

    const vaultMatch = await findVaultLeadByPhone(phoneE164).catch(() => null);
    let crmMatch = null;
    if (!vaultMatch && (!existing || (!existing.leadId && !existing.caseRef))) {
      crmMatch = await matchPhoneInBetterwayCrm(phoneE164).catch(() => null);
    }

    const msg: ExternalLineMessage = {
      id: `extmsg_${crypto.randomBytes(6).toString('hex')}`,
      channel: normChannel,
      direction: input.direction,
      body: scrubVendorText(input.body).slice(0, 4000),
      senderName: input.senderName.slice(0, 120),
      senderUserId: input.senderUserId,
      externalId: input.externalId,
      status: input.status,
      createdAt: nowIso,
      callMeta: input.callMeta,
    };

    const prevMessages = existing?.messages ?? [];
    const nextMessages = [...prevMessages, msg].slice(-MAX_MESSAGES_PER_THREAD);
    const channelsSet = new Set<ExternalLineChannel>(existing?.channelsUsed ?? []);
    channelsSet.add(normChannel);

    const isGenericName = (n?: string) =>
      !n || /^WhatsApp (Client|Enquiry)$/i.test(n.trim()) || /^\+?\d[\d\s-]+$/.test(n.trim());

    const resolvedName =
      vaultMatch?.clientName ||
      crmMatch?.contactName ||
      (!isGenericName(existing?.displayName) ? existing?.displayName : undefined) ||
      (!isGenericName(input.contactName) ? input.contactName : undefined) ||
      phoneE164;

    const detail: ExternalThreadDetail = {
      phoneKey,
      phoneE164,
      displayName: resolvedName,
      channelsUsed: [...channelsSet],
      lastChannel: normChannel,
      lastMessageAt: nowIso,
      lastMessagePreview: msg.body.slice(0, 160),
      unreadCount: input.direction === 'INBOUND' ? (existing?.unreadCount ?? 0) + 1 : 0,
      assignedUserId: input.assignedUserId || vaultMatch?.assignedTo || existing?.assignedUserId || crmMatch?.assignedUserId,
      leadId: input.leadId || existing?.leadId || crmMatch?.leadId,
      caseRef: input.caseRef || vaultMatch?.vaultCode || existing?.caseRef || crmMatch?.caseRef,
      vaultId: input.vaultId || vaultMatch?.id || existing?.vaultId,
      vaultLocked: Boolean(input.vaultId || vaultMatch?.id || existing?.vaultLocked),
      status: existing?.status === 'CLOSED' && input.direction === 'INBOUND' ? 'OPEN' : existing?.status ?? 'OPEN',
      pinned: existing?.pinned ?? false,
      createdAt: existing?.createdAt ?? nowIso,
      messages: nextMessages,
    };

    await saveExternalThread(detail, input.actorId || input.senderUserId || 'SYSTEM_EXT');
    return { thread: detail, message: msg, deduplicated: false };
  });
  if (!result.deduplicated) {
    await broadcastExternalLineUpdate(phoneE164, result.thread.assignedUserId);
  }
  return result;
}

/** Updates an outbound WhatsApp message's delivery/read status when Meta sends a status webhook. */
export async function updateExternalWhatsAppStatus(
  recipientPhone: string,
  wamid: string,
  status: 'sent' | 'delivered' | 'read' | 'failed',
): Promise<boolean> {
  const { phoneKey } = phoneToThreadKey(recipientPhone);
  const updated = await withSharedLock(`ext_thread:${phoneKey}`, async () => {
    const existing = await getExternalThread(phoneKey);
    if (!existing) return null;
    let changed = false;
    const nextMessages = existing.messages.map((m) => {
      if (m.externalId === wamid) {
        changed = true;
        return { ...m, status };
      }
      return m;
    });
    if (!changed) return null;
    await saveExternalThread({ ...existing, messages: nextMessages }, 'SYSTEM_WA_STATUS');
    return existing;
  });
  if (!updated) return false;
  await broadcastExternalLineUpdate(updated.phoneE164, updated.assignedUserId);
  return true;
}

/** Attaches a Cloud PBX recording ID (`call_id_with_rec`) to a matching call bubble in an External Line thread. */
export async function attachRecordingToExternalThread(
  phone: string,
  pbxCallId: string,
  callIdWithRec: string,
): Promise<boolean> {
  const { phoneKey } = phoneToThreadKey(phone);
  const updated = await withSharedLock(`ext_thread:${phoneKey}`, async () => {
    const existing = await getExternalThread(phoneKey);
    if (!existing) return null;
    let changed = false;
    const nextMessages = existing.messages.map((m) => {
      if (normalizeExternalChannel(m.channel) === 'PBX_CALL' && m.callMeta?.pbxCallId === pbxCallId) {
        changed = true;
        return {
          ...m,
          callMeta: {
            ...m.callMeta,
            callIdWithRec,
            hasRecording: true,
          },
        };
      }
      return m;
    });
    if (!changed) return null;
    await saveExternalThread({ ...existing, messages: nextMessages }, 'SYSTEM_PBX');
    return existing;
  });
  if (!updated) return false;
  await broadcastExternalLineUpdate(updated.phoneE164, updated.assignedUserId);
  return true;
}

export async function updateExternalThreadMeta(
  phoneOrKey: string,
  patch: Partial<Pick<ExternalThreadSummary, 'displayName' | 'assignedUserId' | 'leadId' | 'caseRef' | 'status' | 'pinned' | 'unreadCount'>>,
  actorId: string,
): Promise<ExternalThreadDetail | null> {
  const { phoneKey } = phoneToThreadKey(phoneOrKey);
  const updated = await withSharedLock(`ext_thread:${phoneKey}`, async () => {
    const existing = await getExternalThread(phoneKey);
    if (!existing) return null;
    const next: ExternalThreadDetail = {
      ...existing,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim().slice(0, 120) || existing.displayName } : {}),
      ...(patch.assignedUserId !== undefined ? { assignedUserId: patch.assignedUserId || undefined } : {}),
      ...(patch.leadId !== undefined ? { leadId: patch.leadId || undefined } : {}),
      ...(patch.caseRef !== undefined ? { caseRef: patch.caseRef.trim().slice(0, 60) || undefined } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.pinned !== undefined ? { pinned: Boolean(patch.pinned) } : {}),
      ...(patch.unreadCount !== undefined ? { unreadCount: Math.max(0, patch.unreadCount) } : {}),
    };
    await saveExternalThread(next, actorId);
    return next;
  });
  if (!updated) return null;
  await broadcastExternalLineUpdate(updated.phoneE164, updated.assignedUserId);
  return updated;
}
