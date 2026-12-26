import crypto from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import { isOwnerBwUser, resolveBwRole } from '../../shared/bw-staff-access'
import { hashPassword, type SessionUser } from '../auth'
import { q } from '../db'
import { createRecord, getDef, SYSTEM_CTX } from '../engine'
import { storage } from '../integrations/storage'
import { pgPubSub } from '../lib/pg-pubsub'
import { liveDataChannel } from '../lib/live-data'
import { grantInsideCollaborator, isExternalInsideCollaborator } from '../lib/rbac-enforce'
import { liveScope, notify } from '../notify'
import { bad, forbidden, notFound, nowIso, safeJson, todayStr } from '../util'
import { body, idOf } from './helpers'

function readKvJson<T>(key: string, fallback: T): T {
  const raw = q.val<string>(`SELECT value FROM settings WHERE key = ?`, key)
  if (!raw) return fallback
  return safeJson(raw, fallback) as T
}

function writeKvJson(key: string, val: unknown): void {
  q.run(
    `INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    JSON.stringify(val),
    nowIso(),
  )
}

const BLOCKED_ATTACHMENT_RE = /\.(svg|html|htm|js|mjs|cjs|php|exe|bat|cmd|ps1|sh)$/i
const MAX_CHAT_INLINE_BYTES = 15 * 1024 * 1024

export interface StoredExternalWaMessage {
  id: string
  targetKey: string
  phoneE164: string
  displayName: string
  channel: 'WHATSAPP' | 'PBX_CALL' | 'PBX_SMS' | 'INTERNAL_NOTE'
  direction: 'INBOUND' | 'OUTBOUND' | 'INTERNAL'
  body: string
  senderId: number
  senderName: string
  /** 'saved': kept here for the team; the sender sends it from WhatsApp on their own phone. */
  status: 'saved' | 'sent' | 'delivered' | 'read'
  caseRef?: string
  vaultId?: string
  attachment?: {
    file_id: number
    file_name: string
    file_mime: string
    file_size: number
    url: string
  } | null
  createdAt: string
}

interface StoredExternalWaThread {
  phoneKey: string
  phoneE164: string
  displayName: string
  caseRef?: string
  vaultId?: string
  vaultLocked?: boolean
  status: 'OPEN' | 'FOLLOW_UP' | 'CLOSED'
  unreadCount: number
  lastMessageAt: string
  lastMessagePreview: string
  messages: StoredExternalWaMessage[]
}

function normalizeWaTargetKey(raw: string): { key: string; phoneE164: string; vaultId?: number } {
  const trimmed = decodeURIComponent(String(raw || '').trim())
  const vaultMatch = /^vault:(\d+)$/i.exec(trimmed)
  if (vaultMatch) {
    const vid = Number(vaultMatch[1])
    const row = q.get<{ id: number; vault_ref: string; phone_last4: string | null }>(
      `SELECT id, vault_ref, phone_last4 FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`,
      vid,
    )
    return {
      key: `vault:${vid}`,
      phoneE164: row?.phone_last4 ? `••• ${row.phone_last4}` : `vault:${vid}`,
      vaultId: vid,
    }
  }
  const digits = trimmed.replace(/[^\d+]/g, '')
  const e164 = digits.startsWith('+') ? digits : digits ? `+${digits}` : trimmed
  return { key: e164 || trimmed, phoneE164: e164 || trimmed }
}

function readExternalWaStore(): Record<string, StoredExternalWaThread> {
  const raw = readKvJson<unknown>('ext_wa_threads_v1', {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return raw as Record<string, StoredExternalWaThread>
}

function writeExternalWaStore(store: Record<string, StoredExternalWaThread>): void {
  writeKvJson('ext_wa_threads_v1', store)
}

const LINE_MANAGERS = new Set(['OWNER', 'OFFICE_ADMIN', 'TEAM_MANAGER', 'OPERATIONS_MANAGER'])

type LineUser = Pick<SessionUser, 'id' | 'name' | 'party_id'> & SessionUser

/**
 * A client's WhatsApp line belongs to the staff who wrote on it, and to management.
 * A vault line belongs to the person the vault lead is assigned to, and to the Owners.
 */
function canSeeClientLine(user: LineUser, thread: Pick<StoredExternalWaThread, 'phoneKey' | 'messages'>): boolean {
  if (user.party_id) return false
  if (isOwnerBwUser(user)) return true
  const vault = /^vault:(\d+)$/i.exec(thread.phoneKey)
  if (vault) {
    return Boolean(
      q.get(`SELECT 1 AS ok FROM crm_vault_leads WHERE id = ? AND assigned_user_id = ? AND deleted_at IS NULL`, Number(vault[1]), user.id),
    )
  }
  if (LINE_MANAGERS.has(String(resolveBwRole(user)))) return true
  return (thread.messages ?? []).some(m => Number(m.senderId) === Number(user.id))
}

function assertClientLine(user: LineUser, thread: StoredExternalWaThread | undefined, vaultId?: number): void {
  if (!thread && !vaultId) return
  if (!canSeeClientLine(user, thread ?? { phoneKey: `vault:${vaultId}`, messages: [] })) {
    throw forbidden('This client is handled by another colleague. Ask your manager if you need to take over.')
  }
}

/** Whether this file was shared on a client WhatsApp line this person can open. */
export function isFileOnVisibleClientLine(user: LineUser, fileId: number): boolean {
  if (!(fileId > 0)) return false
  return Object.values(readExternalWaStore()).some(
    t => (t.messages ?? []).some(m => Number(m.attachment?.file_id ?? 0) === fileId) && canSeeClientLine(user, t),
  )
}

export function listExternalWhatsAppThreadsForUser(user: LineUser) {
  if (user.party_id) return []
  const store = readExternalWaStore()
  const threads: StoredExternalWaThread[] = Object.values(store).filter(t => canSeeClientLine(user, t))

  // Ensure assigned CRM Vault leads also appear as ready-to-message WhatsApp threads
  const vaultRows = isOwnerBwUser(user)
    ? q.all<any>(
        `SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, status, agent_notes, created_at
         FROM crm_vault_leads WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 60`,
      )
    : q.all<any>(
        `SELECT id, vault_ref, phone_last4, community_area, mortgage_purpose, status, agent_notes, created_at
         FROM crm_vault_leads WHERE deleted_at IS NULL AND assigned_user_id = ? ORDER BY id DESC LIMIT 60`,
        user.id,
      )

  const seenKeys = new Set(threads.map(t => t.phoneKey))
  for (const v of vaultRows) {
    const k = `vault:${v.id}`
    if (seenKeys.has(k)) continue
    seenKeys.add(k)
    threads.push({
      phoneKey: k,
      phoneE164: v.phone_last4 ? `••• ${v.phone_last4}` : v.vault_ref,
      displayName: `${v.vault_ref}${v.community_area ? ` · ${v.community_area}` : ''}`,
      caseRef: v.vault_ref,
      vaultId: String(v.id),
      vaultLocked: true,
      status: 'OPEN',
      unreadCount: 0,
      lastMessageAt: v.created_at || nowIso(),
      lastMessagePreview: v.agent_notes || `${v.mortgage_purpose || 'Mortgage Enquiry'} · Tap to message on WhatsApp`,
      messages: [],
    })
  }

  return threads.sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')))
}

export function getExternalWhatsAppThreadForUser(
  user: LineUser,
  rawTarget: string,
): StoredExternalWaThread {
  if (user.party_id) throw forbidden('External collaborators cannot access client WhatsApp lines')
  const { key, phoneE164, vaultId } = normalizeWaTargetKey(rawTarget)
  const store = readExternalWaStore()
  assertClientLine(user, store[key], vaultId)
  if (store[key]) {
    if (store[key]!.unreadCount > 0) {
      store[key]!.unreadCount = 0
      writeExternalWaStore(store)
    }
    return store[key]!
  }
  if (vaultId) {
    const v = q.get<any>(`SELECT * FROM crm_vault_leads WHERE id = ? AND deleted_at IS NULL`, vaultId)
    return {
      phoneKey: key,
      phoneE164,
      displayName: v ? `${v.vault_ref}${v.community_area ? ` · ${v.community_area}` : ''}` : key,
      caseRef: v?.vault_ref,
      vaultId: String(vaultId),
      vaultLocked: true,
      status: 'OPEN',
      unreadCount: 0,
      lastMessageAt: v?.created_at || nowIso(),
      lastMessagePreview: v?.agent_notes || 'WhatsApp Business Line Ready',
      messages: [],
    }
  }
  return {
    phoneKey: key,
    phoneE164,
    displayName: phoneE164,
    status: 'OPEN',
    unreadCount: 0,
    lastMessageAt: nowIso(),
    lastMessagePreview: 'WhatsApp Business Line Ready',
    messages: [],
  }
}

export async function appendExternalWhatsAppMessage(
  user: LineUser,
  rawTarget: string,
  input: {
    mode?: 'WHATSAPP' | 'INTERNAL_NOTE' | 'PBX_SMS'
    body?: string
    text?: string
    contactName?: string
    attachment_base64?: string
    file_name?: string
    file_mime?: string
  },
): Promise<{ thread: StoredExternalWaThread; message: StoredExternalWaMessage }> {
  if (user.party_id) throw forbidden('External collaborators cannot dispatch client WhatsApp lines')
  const { key, phoneE164, vaultId } = normalizeWaTargetKey(rawTarget)
  const text = String(input.body ?? input.text ?? '').trim()
  const hasAttachment = Boolean(input.attachment_base64 && input.file_name)
  if (!text && !hasAttachment) throw bad('Message text or attachment is required')
  assertClientLine(user, readExternalWaStore()[key], vaultId)

  let storedAtt: StoredExternalWaMessage['attachment'] = null
  if (hasAttachment) {
    const att = await storeInlineChatAttachment(user.id, String(input.file_name), String(input.file_mime || 'application/octet-stream'), String(input.attachment_base64))
    storedAtt = {
      file_id: att.id,
      file_name: att.fileName,
      file_mime: att.mimeType,
      file_size: att.sizeBytes,
      url: `/api/files/${att.id}`,
    }
  }

  const store = readExternalWaStore()
  const existing = store[key] ?? getExternalWhatsAppThreadForUser(user, rawTarget)
  const now = nowIso()
  const isInternal = input.mode === 'INTERNAL_NOTE'
  const displayName = String(input.contactName || existing.displayName || phoneE164).trim()

  const msg: StoredExternalWaMessage = {
    id: `wa-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    targetKey: key,
    phoneE164,
    displayName,
    channel: isInternal ? 'INTERNAL_NOTE' : input.mode === 'PBX_SMS' ? 'PBX_SMS' : 'WHATSAPP',
    direction: isInternal ? 'INTERNAL' : 'OUTBOUND',
    body: (text || (storedAtt ? `📎 ${storedAtt.file_name}` : '')).slice(0, 4000),
    senderId: user.id,
    senderName: user.name,
    status: 'saved',
    caseRef: existing.caseRef,
    vaultId: existing.vaultId,
    attachment: storedAtt,
    createdAt: now,
  }

  const nextThread: StoredExternalWaThread = {
    ...existing,
    displayName,
    lastMessageAt: now,
    lastMessagePreview: isInternal ? `[Team Note] ${msg.body}` : msg.body,
    messages: [...(existing.messages || []).slice(-199), msg],
  }
  store[key] = nextThread
  writeExternalWaStore(store)

  if (vaultId) {
    try {
      q.run(
        `UPDATE crm_vault_leads SET last_contacted_at = ?, updated_at = ? WHERE id = ?`,
        now,
        now,
        vaultId,
      )
    } catch {
      /* optional vault timestamp update */
    }
  }

  return { thread: nextThread, message: msg }
}

async function storeInlineChatAttachment(
  userId: number,
  rawName: string,
  rawMime: string,
  rawBase64: string,
): Promise<{ id: number; fileName: string; mimeType: string; sizeBytes: number; key: string }> {
  const fileName = String(rawName || 'attachment.bin').trim().slice(0, 140) || 'attachment.bin'
  const mimeType = String(rawMime || 'application/octet-stream').trim().slice(0, 120)
  if (BLOCKED_ATTACHMENT_RE.test(fileName) || mimeType.toLowerCase().includes('svg')) {
    throw bad('Executable scripts and SVG files are blocked for security')
  }
  const cleanB64 = rawBase64.includes(',') ? rawBase64.slice(rawBase64.indexOf(',') + 1) : rawBase64
  const buf = Buffer.from(cleanB64, 'base64')
  if (!buf.byteLength) throw bad('Attachment payload is empty')
  if (buf.byteLength > MAX_CHAT_INLINE_BYTES) throw bad('Attachment exceeds 15 MB limit')

  const safeBase = fileName.replace(/[^a-z0-9._-]/gi, '_').slice(-80) || 'file.bin'
  const key = `inside_chat/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeBase}`
  const stored = await storage.putObject(key, buf, mimeType)
  const now = nowIso()
  const id = q.insert(
    `INSERT INTO attachments(file_name, category, link_entity, link_id, size, mime, stored_name, doc_version, created_at, updated_at, created_by)
     VALUES (?, 'Chat Attachment', 'attachments', NULL, ?, ?, ?, 1, ?, ?, ?)`,
    fileName,
    buf.byteLength,
    mimeType,
    stored.key,
    now,
    now,
    userId,
  )
  return { id, fileName, mimeType, sizeBytes: buf.byteLength, key: stored.key }
}

function getDefaultCollaboratorRoleId(): number {
  const advisorRole = q.val<number>(
    `SELECT id FROM roles WHERE lower(name) LIKE '%advisor%' OR lower(name) LIKE '%consultant%' ORDER BY id ASC LIMIT 1`,
  )
  if (advisorRole) return advisorRole
  const anyNonOwner = q.val<number>(
    `SELECT id FROM roles WHERE lower(name) NOT LIKE '%owner%' ORDER BY id ASC LIMIT 1`,
  )
  return anyNonOwner || (q.val<number>(`SELECT id FROM roles ORDER BY id ASC LIMIT 1`) ?? 1)
}

export function ensureExternalCollaboratorAccount(input: {
  name: string
  companyName?: string
  roleLabel?: string
  email: string
  phone?: string
  password?: string
  /** Managers only: set a new password for an external login that already exists. */
  canResetPassword?: boolean
}): {
  userId: number
  partyId: number
  name: string
  email: string
  phone: string
  companyName: string
  designation: string
  isExternal: true
} {
  const email = String(input.email || '').trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw bad('Valid external collaborator email is required')
  }
  const fullName = String(input.name || email.split('@')[0] || 'External Partner').trim().slice(0, 120)
  const companyName = String(input.companyName || fullName).trim().slice(0, 140)
  const designation = String(input.roleLabel || 'External Partner').trim().slice(0, 100)
  const phone = String(input.phone || '').trim().slice(0, 40)

  const existingUser = q.get<any>(`SELECT * FROM users WHERE lower(email) = ? AND deleted_at IS NULL LIMIT 1`, email)
  if (existingUser && !existingUser.party_id) {
    throw bad('This email belongs to an internal Betterway staff member')
  }

  let partyId = Number(existingUser?.party_id || 0)
  if (!partyId) {
    const existingParty = q.get<{ id: number }>(
      `SELECT id FROM parties WHERE lower(COALESCE(email, '')) = ? AND deleted_at IS NULL LIMIT 1`,
      email,
    )
    if (existingParty) {
      partyId = existingParty.id
    } else {
      const createdParty = createRecord(
        getDef('parties'),
        {
          name: companyName,
          contact_person: fullName,
          email,
          phone: phone || undefined,
          status: 'Active',
          is_customer: false,
          is_partner_agency: true,
        },
        SYSTEM_CTX,
      )
      partyId = Number(createdParty.id)
    }
  }

  let userId = Number(existingUser?.id || 0)
  const initialPassword =
    input.password && String(input.password).length >= 10
      ? String(input.password)
      : `BwExt${crypto.randomBytes(8).toString('hex')}!9`

  if (!userId) {
    const createdUser = createRecord(
      getDef('users'),
      {
        name: fullName,
        email,
        role_id: getDefaultCollaboratorRoleId(),
        phone: phone || undefined,
        designation: `${designation} · ${companyName}`.slice(0, 120),
        party_id: partyId,
        password: initialPassword,
        active: true,
        must_change_password: false,
      },
      SYSTEM_CTX,
    )
    userId = Number(createdUser.id)
  } else if (input.password && String(input.password).length >= 10) {
    if (!input.canResetPassword) {
      throw forbidden('This external contact already has a login. Ask a manager to set a new password.')
    }
    q.run(`UPDATE users SET password_hash = ?, active = 1, updated_at = ? WHERE id = ?`, hashPassword(String(input.password)), nowIso(), userId)
    q.run(`DELETE FROM sessions WHERE user_id = ?`, userId)
  }

  // Grant ONLY Betterway Inside chat/call capability (zero internal CRM, Vault, Finance, or Admin access!)
  grantInsideCollaborator(userId)

  return {
    userId,
    partyId,
    name: fullName,
    email,
    phone,
    companyName,
    designation,
    isExternal: true,
  }
}

function publishToThreadMembers(threadId: number, payload: Record<string, unknown>, excludeUserId?: number): number[] {
  const members = q.all<{ user_id: number; muted: number | null }>(
    `SELECT user_id, muted FROM chat_members WHERE thread_id = ?`,
    threadId,
  )
  const recipientIds: number[] = []
  for (const m of members) {
    const uid = Number(m.user_id)
    if (excludeUserId && uid === excludeUserId) continue
    recipientIds.push(uid)
    void pgPubSub.publish(`chat:${liveScope()}:${uid}`, payload)
  }
  return recipientIds
}

export function enrichChatThreadsForUser(viewerUserId: number): Array<Record<string, any>> {
  const today = todayStr()
  const checkedInUserIds = new Set<number>(
    q
      .all<{ user_id: number }>(
        `SELECT DISTINCT e.user_id
         FROM attendance a
         INNER JOIN employees e ON e.id = a.employee_id
         WHERE a.att_date = ? AND a.check_in IS NOT NULL AND a.deleted_at IS NULL AND e.user_id IS NOT NULL`,
        today,
      )
      .map(r => Number(r.user_id)),
  )

  const threads = q.all<Record<string, any>>(
    `SELECT t.*, m.role AS my_role, m.last_read_id, m.last_delivered_id, m.pinned, m.muted, m.archived
     FROM chat_threads t
     INNER JOIN chat_members m ON m.thread_id = t.id AND m.user_id = ?
     ORDER BY COALESCE(m.pinned, 0) DESC, t.id DESC
     LIMIT 250`,
    viewerUserId,
  )
  if (!threads.length) return []

  const threadIds = threads.map(t => Number(t.id))
  const placeholders = threadIds.map(() => '?').join(',')

  const allMembers = q.all<Record<string, any>>(
    `SELECT cm.thread_id, cm.user_id, cm.role, cm.last_read_id, cm.last_delivered_id,
            u.name, u.email, u.designation, u.phone, u.emp_code, u.party_id,
            p.name AS company_name
     FROM chat_members cm
     LEFT JOIN users u ON u.id = cm.user_id
     LEFT JOIN parties p ON p.id = u.party_id
     WHERE cm.thread_id IN (${placeholders})
     ORDER BY cm.thread_id ASC, cm.user_id ASC`,
    ...threadIds,
  )

  const membersByThread = new Map<number, Array<Record<string, any>>>()
  for (const m of allMembers) {
    const tid = Number(m.thread_id)
    const uid = Number(m.user_id)
    const list = membersByThread.get(tid) ?? []
    list.push({
      id: uid,
      user_id: uid,
      name: m.name || `User #${uid}`,
      email: m.email || '',
      designation: m.designation || (m.party_id ? 'External Partner' : 'Betterway Staff'),
      phone: m.phone || '',
      emp_code: m.emp_code || '',
      is_external: Boolean(m.party_id),
      company_name: m.company_name || null,
      online: checkedInUserIds.has(uid),
      role: m.role || 'member',
      last_read_id: m.last_read_id ? Number(m.last_read_id) : 0,
      last_delivered_id: m.last_delivered_id ? Number(m.last_delivered_id) : 0,
    })
    membersByThread.set(tid, list)
  }

  const enriched = threads.map(t => {
    const tid = Number(t.id)
    const members = membersByThread.get(tid) ?? []
    const otherMembers = members.filter(m => Number(m.user_id) !== Number(viewerUserId))
    const peer = t.kind === 'dm' ? otherMembers[0] ?? members[0] ?? null : null
    const myLastRead = Number(t.last_read_id || 0)

    const unreadCount =
      q.val<number>(
        `SELECT COUNT(*) FROM chat_messages
         WHERE thread_id = ? AND deleted_at IS NULL AND user_id <> ? AND id > ?`,
        tid,
        viewerUserId,
        myLastRead,
      ) ?? 0

    const lastMsg = q.get<Record<string, any>>(
      `SELECT m.id, m.user_id, m.kind, m.body, m.file_name, m.file_mime, m.deleted_at, m.edited_at, m.forwarded, m.created_at,
              u.name AS sender_name
       FROM chat_messages m
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.thread_id = ?
       ORDER BY m.id DESC LIMIT 1`,
      tid,
    )

    let deliveryStatus: 'sent' | 'delivered' | 'read' = 'sent'
    if (lastMsg && Number(lastMsg.user_id) === Number(viewerUserId) && otherMembers.length > 0) {
      const mid = Number(lastMsg.id)
      const anyRead = otherMembers.some(m => Number(m.last_read_id || 0) >= mid)
      const anyDelivered = otherMembers.some(m => Number(m.last_delivered_id || 0) >= mid || Number(m.last_read_id || 0) >= mid)
      deliveryStatus = anyRead ? 'read' : anyDelivered ? 'delivered' : 'sent'
    }

    const isGenericDmTitle = !t.title || t.title === 'Direct Chat' || t.title.startsWith('DM ·')
    const displayTitle =
      t.kind === 'dm' && peer
        ? peer.name
        : isGenericDmTitle && peer
          ? peer.name
          : t.title || 'Mortgage Team Chat'

    return {
      ...t,
      id: tid,
      pinned: Boolean(t.pinned),
      muted: Boolean(t.muted),
      archived: Boolean(t.archived),
      display_title: displayTitle,
      title: t.kind === 'dm' && peer ? peer.name : t.title,
      peer,
      members,
      member_count: members.length,
      is_external_thread: t.kind === 'external' || members.some(m => m.is_external),
      unread_count: Number(unreadCount),
      last_message_at: lastMsg?.created_at || t.created_at,
      last_message: lastMsg
        ? {
            id: Number(lastMsg.id),
            user_id: Number(lastMsg.user_id),
            sender_name: lastMsg.sender_name || 'Colleague',
            kind: lastMsg.deleted_at ? 'deleted' : lastMsg.kind || 'text',
            body: lastMsg.deleted_at ? 'This message was deleted' : String(lastMsg.body || ''),
            file_name: lastMsg.deleted_at ? null : lastMsg.file_name || null,
            file_mime: lastMsg.deleted_at ? null : lastMsg.file_mime || null,
            deleted: Boolean(lastMsg.deleted_at),
            edited_at: lastMsg.edited_at || null,
            forwarded: Boolean(lastMsg.forwarded),
            created_at: lastMsg.created_at,
            delivery_status: deliveryStatus,
          }
        : null,
    }
  })

  return enriched.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinDiff !== 0) return pinDiff
    const timeDiff = String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''))
    if (timeDiff !== 0) return timeDiff
    return Number(b.id) - Number(a.id)
  })
}

export function enrichThreadMessages(threadId: number, viewerUserId: number, limit = 120): Array<Record<string, any>> {
  const members = q.all<{ user_id: number; last_read_id: number | null; last_delivered_id: number | null }>(
    `SELECT user_id, last_read_id, last_delivered_id FROM chat_members WHERE thread_id = ?`,
    threadId,
  )
  const otherMembers = members.filter(m => Number(m.user_id) !== Number(viewerUserId))

  const rows = q
    .all<Record<string, any>>(
      `SELECT m.*, u.name AS sender_name, u.designation AS sender_designation, u.party_id AS sender_party_id,
              p.name AS sender_company_name
       FROM chat_messages m
       LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN parties p ON p.id = u.party_id
       WHERE m.thread_id = ?
       ORDER BY m.id DESC
       LIMIT ?`,
      threadId,
      limit,
    )
    .reverse()

  if (!rows.length) return []

  // Mark delivered up to latest message for viewer
  const maxId = Math.max(...rows.map(r => Number(r.id)))
  const myMember = members.find(m => Number(m.user_id) === Number(viewerUserId))
  if (myMember && maxId > Number(myMember.last_delivered_id || 0)) {
    q.run(
      `UPDATE chat_members SET last_delivered_id = ? WHERE thread_id = ? AND user_id = ?`,
      maxId,
      threadId,
      viewerUserId,
    )
    publishToThreadMembers(
      threadId,
      {
        type: 'receipt',
        kind: 'delivered',
        threadId,
        userId: viewerUserId,
        lastDeliveredId: maxId,
        at: nowIso(),
      },
      viewerUserId,
    )
  }

  const msgIds = rows.map(r => Number(r.id))
  const msgPh = msgIds.map(() => '?').join(',')

  const reactionRows = q.all<{ message_id: number; user_id: number; emoji: string }>(
    `SELECT message_id, user_id, emoji FROM chat_reactions WHERE message_id IN (${msgPh}) ORDER BY created_at ASC`,
    ...msgIds,
  )
  const reactionsByMsg = new Map<number, Array<{ emoji: string; count: number; userIds: number[]; reactedByMe: boolean }>>()
  const grouped = new Map<string, number[]>()
  for (const r of reactionRows) {
    const key = `${r.message_id}::${r.emoji}`
    const arr = grouped.get(key) ?? []
    arr.push(Number(r.user_id))
    grouped.set(key, arr)
  }
  for (const [key, uids] of grouped.entries()) {
    const [midStr, emoji] = key.split('::')
    const mid = Number(midStr)
    const list = reactionsByMsg.get(mid) ?? []
    list.push({
      emoji: emoji || '👍',
      count: uids.length,
      userIds: uids,
      reactedByMe: uids.includes(Number(viewerUserId)),
    })
    reactionsByMsg.set(mid, list)
  }

  const replyIds = [...new Set(rows.map(r => Number(r.reply_to_id || 0)).filter(n => n > 0))]
  const replyMap = new Map<number, Record<string, any>>()
  if (replyIds.length > 0) {
    const rPh = replyIds.map(() => '?').join(',')
    const replyRows = q.all<Record<string, any>>(
      `SELECT m.id, m.user_id, m.kind, m.body, m.file_name, m.deleted_at, u.name AS sender_name
       FROM chat_messages m
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.id IN (${rPh})`,
      ...replyIds,
    )
    for (const r of replyRows) {
      replyMap.set(Number(r.id), {
        id: Number(r.id),
        user_id: Number(r.user_id),
        sender_name: r.sender_name || 'Colleague',
        kind: r.deleted_at ? 'deleted' : r.kind || 'text',
        body: r.deleted_at ? 'This message was deleted' : String(r.body || '').slice(0, 240),
        file_name: r.deleted_at ? null : r.file_name || null,
      })
    }
  }

  return rows.map(m => {
    const mid = Number(m.id)
    const isDeleted = Boolean(m.deleted_at)
    const isMine = Number(m.user_id) === Number(viewerUserId)
    let deliveryStatus: 'sent' | 'delivered' | 'read' = 'sent'
    if (isMine && otherMembers.length > 0) {
      const anyRead = otherMembers.some(om => Number(om.last_read_id || 0) >= mid)
      const anyDelivered = otherMembers.some(
        om => Number(om.last_delivered_id || 0) >= mid || Number(om.last_read_id || 0) >= mid,
      )
      deliveryStatus = anyRead ? 'read' : anyDelivered ? 'delivered' : 'sent'
    }

    const fileId = !isDeleted && m.file_stored && /^\d+$/.test(String(m.file_stored)) ? Number(m.file_stored) : null
    const attachment =
      !isDeleted && (fileId || m.file_name)
        ? {
            file_id: fileId,
            file_name: m.file_name || 'attachment',
            file_mime: m.file_mime || 'application/octet-stream',
            file_size: Number(m.file_size || 0),
            url: fileId ? `/api/files/${fileId}` : null,
          }
        : null

    return {
      id: mid,
      thread_id: Number(m.thread_id),
      user_id: Number(m.user_id),
      sender_name: m.sender_name || 'Colleague',
      sender_designation: m.sender_designation || (m.sender_party_id ? 'External Partner' : 'Betterway Staff'),
      sender_is_external: Boolean(m.sender_party_id),
      sender_company_name: m.sender_company_name || null,
      kind: isDeleted ? 'deleted' : m.kind || 'text',
      body: isDeleted ? '' : String(m.body || ''),
      deleted: isDeleted,
      deleted_at: m.deleted_at || null,
      edited_at: isDeleted ? null : m.edited_at || null,
      forwarded: !isDeleted && Boolean(m.forwarded),
      reply_to_id: m.reply_to_id ? Number(m.reply_to_id) : null,
      reply_to: m.reply_to_id ? replyMap.get(Number(m.reply_to_id)) ?? null : null,
      attachment,
      reactions: isDeleted ? [] : reactionsByMsg.get(mid) ?? [],
      delivery_status: deliveryStatus,
      created_at: m.created_at,
    }
  })
}

export const chatRoutes: FastifyPluginAsync = async app => {
  // 1. Unified Internal + External Staff Directory for Betterway Inside
  app.get('/api/chat/directory', async req => {
    const user = req.user!
    const today = todayStr()
    const checkedInIds = new Set<number>(
      q
        .all<{ user_id: number }>(
          `SELECT DISTINCT e.user_id
           FROM attendance a
           INNER JOIN employees e ON e.id = a.employee_id
           WHERE a.att_date = ? AND a.check_in IS NOT NULL AND a.deleted_at IS NULL AND e.user_id IS NOT NULL`,
          today,
        )
        .map(r => Number(r.user_id)),
    )

    if (user.party_id) {
      // External collaborator only sees members of threads they belong to
      const shared = q.all<any>(
        `SELECT DISTINCT u.id, u.emp_code, u.name, u.email, u.designation, u.phone, u.party_id, p.name AS company_name
         FROM users u
         INNER JOIN chat_members cm_peer ON cm_peer.user_id = u.id
         INNER JOIN chat_members cm_me ON cm_me.thread_id = cm_peer.thread_id AND cm_me.user_id = ?
         LEFT JOIN parties p ON p.id = u.party_id
         WHERE u.deleted_at IS NULL AND u.active = 1 AND u.id <> ?
         ORDER BY u.name ASC`,
        user.id,
        user.id,
      )
      const internal = shared
        .filter(u => !u.party_id)
        .map(u => ({
          id: Number(u.id),
          userId: Number(u.id),
          name: u.name,
          email: u.email,
          phone: u.phone || '',
          designation: u.designation || 'Betterway Staff',
          companyName: 'Betterway Mortgages',
          isExternal: false,
          online: checkedInIds.has(Number(u.id)),
        }))
      const external = shared
        .filter(u => Boolean(u.party_id))
        .map(u => ({
          id: Number(u.id),
          userId: Number(u.id),
          name: u.name,
          email: u.email,
          phone: u.phone || '',
          designation: u.designation || 'External Partner',
          companyName: u.company_name || 'External Partner',
          isExternal: true,
          online: false,
        }))
      return { ok: true, internal, external, members: [...internal, ...external] }
    }

    const internalRows = q.all<any>(
      `SELECT u.id, u.emp_code, u.name, u.email, u.designation, u.phone, r.name AS role_name
       FROM users u
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NULL
       ORDER BY u.id ASC`,
    )
    const internal = internalRows.map(u => ({
      id: Number(u.id),
      userId: Number(u.id),
      emp_code: u.emp_code || '',
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      designation: u.designation || u.role_name || 'Betterway Staff',
      companyName: 'Betterway Mortgages',
      isExternal: false,
      online: checkedInIds.has(Number(u.id)),
    }))

    const externalUsers = q.all<any>(
      `SELECT u.id, u.name, u.email, u.designation, u.phone, u.party_id, p.name AS company_name
       FROM users u
       LEFT JOIN parties p ON p.id = u.party_id
       WHERE u.deleted_at IS NULL AND u.active = 1 AND u.party_id IS NOT NULL
       ORDER BY u.id DESC`,
    )
    const seenEmails = new Set<string>(externalUsers.map(u => String(u.email || '').toLowerCase()))
    const external: Array<Record<string, any>> = externalUsers.map(u => ({
      id: Number(u.id),
      userId: Number(u.id),
      partyId: Number(u.party_id),
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      designation: u.designation || 'External Partner',
      companyName: u.company_name || 'External Partner',
      isExternal: true,
      online: false,
    }))

    // Include approved / active partner agencies so staff can message them in 1 tap (auto-provisioned on thread creation)
    const partnerAgencies = q.all<any>(
      `SELECT id, partner_code, company_name, contact_name, email, phone, status
       FROM partner_agencies
       WHERE deleted_at IS NULL AND COALESCE(status, '') NOT IN ('Rejected', 'Suspended')
       ORDER BY id DESC LIMIT 100`,
    )
    for (const pa of partnerAgencies) {
      const em = String(pa.email || '').trim().toLowerCase()
      if (!em || seenEmails.has(em)) continue
      seenEmails.add(em)
      external.push({
        id: -Number(pa.id),
        userId: null,
        partnerAgencyId: Number(pa.id),
        name: pa.contact_name || pa.company_name,
        email: em,
        phone: pa.phone || '',
        designation: `Partner Brokerage (${pa.partner_code || 'RERA'})`,
        companyName: pa.company_name,
        isExternal: true,
        online: false,
      })
    }

    return {
      ok: true,
      internal,
      external,
      members: [...internal, ...external],
    }
  })

  // 2. Add / Onboard External Partner, Bank RM, or External Staff into Betterway Inside
  app.post('/api/chat/external-contact', async (req, reply) => {
    const user = req.user!
    if (user.party_id) throw forbidden('Only internal Betterway staff can invite external collaborators')
    const b = body<{
      name?: string
      companyName?: string
      roleLabel?: string
      email?: string
      phone?: string
      enableLogin?: boolean
      password?: string
      partnerAgencyId?: number
    }>(req)
    const canResetPassword = isOwnerBwUser(user) || LINE_MANAGERS.has(String(resolveBwRole(user)))

    if (b.partnerAgencyId) {
      const pa = q.get<any>(`SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, Number(b.partnerAgencyId))
      if (!pa) throw notFound('Partner agency not found')
      const provisioned = ensureExternalCollaboratorAccount({
        name: pa.contact_name || pa.company_name,
        companyName: pa.company_name,
        roleLabel: `Partner Brokerage (${pa.partner_code || 'RERA'})`,
        email: pa.email,
        phone: pa.phone,
        password: b.enableLogin ? b.password : undefined,
        canResetPassword,
      })
      reply.code(201)
      return { ok: true, contact: provisioned }
    }

    const provisioned = ensureExternalCollaboratorAccount({
      name: String(b.name || '').trim(),
      companyName: b.companyName,
      roleLabel: b.roleLabel,
      email: String(b.email || '').trim(),
      phone: b.phone,
      password: b.enableLogin ? b.password : undefined,
      canResetPassword,
    })
    reply.code(201)
    return { ok: true, contact: provisioned }
  })

  // 3. List WhatsApp-Enriched Chat Threads
  app.get('/api/chat/threads', async req => {
    const user = req.user!
    const includeArchived = String((req.query as any)?.includeArchived || '') === '1'
    const all = enrichChatThreadsForUser(user.id)
    const threads = includeArchived ? all : all
    return { ok: true, threads }
  })

  // 4. Create Thread (with 1:1 DM Deduplication + External Partner Auto-Link)
  app.post('/api/chat/threads', async (req, reply) => {
    const user = req.user!
    const b = body<{
      title?: string
      kind?: string
      description?: string
      memberIds?: number[]
      partnerAgencyId?: number
    }>(req)

    const resolvedMemberIds = new Set<number>([user.id])
    if (Array.isArray(b.memberIds)) {
      for (const rawId of b.memberIds) {
        const n = Number(rawId)
        if (n > 0) {
          resolvedMemberIds.add(n)
        } else if (n < 0 && !user.party_id) {
          // Negative ID represents an unprovisioned partner_agencies row from /api/chat/directory
          const pa = q.get<any>(`SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, Math.abs(n))
          if (pa?.email) {
            const ext = ensureExternalCollaboratorAccount({
              name: pa.contact_name || pa.company_name,
              companyName: pa.company_name,
              roleLabel: `Partner Brokerage (${pa.partner_code || 'RERA'})`,
              email: pa.email,
              phone: pa.phone,
            })
            resolvedMemberIds.add(ext.userId)
          }
        }
      }
    }

    if (b.partnerAgencyId && !user.party_id) {
      const pa = q.get<any>(`SELECT * FROM partner_agencies WHERE id = ? AND deleted_at IS NULL`, Number(b.partnerAgencyId))
      if (pa?.email) {
        const ext = ensureExternalCollaboratorAccount({
          name: pa.contact_name || pa.company_name,
          companyName: pa.company_name,
          roleLabel: `Partner Brokerage (${pa.partner_code || 'RERA'})`,
          email: pa.email,
          phone: pa.phone,
        })
        resolvedMemberIds.add(ext.userId)
      }
    }

    const otherIds = [...resolvedMemberIds].filter(uid => uid !== user.id)
    if (user.party_id) {
      if (b.kind && b.kind !== 'dm') {
        throw forbidden('External collaborators can only message in invited groups or direct chats')
      }
      for (const targetUid of otherIds) {
        const sharesThread = q.get(
          `SELECT cm1.thread_id
           FROM chat_members cm1
           INNER JOIN chat_members cm2 ON cm2.thread_id = cm1.thread_id
           WHERE cm1.user_id = ? AND cm2.user_id = ? LIMIT 1`,
          user.id,
          targetUid,
        )
        if (!sharesThread) throw forbidden('External collaborators can only message linked Betterway contacts')
      }
    }

    const requestedKind = b.kind === 'dm' ? 'dm' : b.kind === 'channel' ? 'channel' : b.kind === 'external' ? 'external' : 'group'
    const kind = requestedKind === 'dm' && otherIds.length <= 1 ? 'dm' : requestedKind

    // Deduplicate 1:1 Direct Message threads so two colleagues never end up with duplicate DM threads
    if (kind === 'dm' && otherIds.length === 1) {
      const peerId = otherIds[0]!
      const existingDm = q.get<{ id: number }>(
        `SELECT t.id
         FROM chat_threads t
         INNER JOIN chat_members m1 ON m1.thread_id = t.id AND m1.user_id = ?
         INNER JOIN chat_members m2 ON m2.thread_id = t.id AND m2.user_id = ?
         WHERE t.kind = 'dm'
           AND (SELECT COUNT(*) FROM chat_members cm WHERE cm.thread_id = t.id) = 2
         ORDER BY t.id ASC LIMIT 1`,
        user.id,
        peerId,
      )
      if (existingDm) {
        q.run(`UPDATE chat_members SET archived = 0 WHERE thread_id = ? AND user_id = ?`, existingDm.id, user.id)
        const thread = enrichChatThreadsForUser(user.id).find(t => Number(t.id) === Number(existingDm.id))
        return { ok: true, deduplicated: true, thread: thread ?? q.get(`SELECT * FROM chat_threads WHERE id = ?`, existingDm.id) }
      }
    }

    let defaultTitle = kind === 'dm' ? 'Direct Chat' : 'Mortgage Team Group'
    if (kind === 'dm' && otherIds.length === 1) {
      const peerName = q.val<string>(`SELECT name FROM users WHERE id = ?`, otherIds[0]!)
      if (peerName) defaultTitle = peerName
    }

    const now = nowIso()
    const tid = q.insert(
      `INSERT INTO chat_threads(title, kind, description, created_by, created_at) VALUES (?, ?, ?, ?, ?)`,
      String(b.title?.trim() || defaultTitle).slice(0, 140),
      kind,
      String(b.description ?? '').slice(0, 500),
      user.id,
      now,
    )
    for (const uid of resolvedMemberIds) {
      q.run(
        `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        tid,
        uid,
        uid === user.id ? 'owner' : 'member',
        now,
      )
    }

    const enriched = enrichChatThreadsForUser(user.id).find(t => Number(t.id) === Number(tid))
    publishToThreadMembers(tid, { type: 'thread_created', threadId: tid, byUserId: user.id, at: now }, user.id)
    reply.code(201)
    return { ok: true, thread: enriched ?? q.get(`SELECT * FROM chat_threads WHERE id = ?`, tid) }
  })

  // 5. Fetch Thread Messages (WhatsApp-grade: reply_to, reactions, attachments, delivery_status, deleted tombstones)
  app.get('/api/chat/threads/:id/messages', async req => {
    const user = req.user!
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember && (user.party_id || !user.isOwner)) throw forbidden('Not a member of this thread')
    const limit = Math.min(250, Math.max(20, Number((req.query as any)?.limit || 100)))
    const messages = enrichThreadMessages(threadId, user.id, limit)
    const thread = enrichChatThreadsForUser(user.id).find(t => Number(t.id) === threadId) ?? null
    return { ok: true, thread, messages }
  })

  // 6. Send Message (Text, Quoted Reply, Forwarded, or File/Photo/PDF/Audio Attachment)
  app.post('/api/chat/threads/:id/messages', async (req, reply) => {
    const user = req.user!
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember) throw forbidden('Not a member of this thread')

    const b = body<{
      body?: string
      kind?: string
      reply_to_id?: number
      forwarded?: boolean
      file_id?: number
      file_name?: string
      file_mime?: string
      file_size?: number
      attachment_base64?: string
    }>(req)

    let fileStored: string | null = null
    let fileName: string | null = null
    let fileMime: string | null = null
    let fileSize: number | null = null

    if (b.attachment_base64 && b.file_name) {
      const stored = await storeInlineChatAttachment(
        user.id,
        b.file_name,
        b.file_mime || 'application/octet-stream',
        b.attachment_base64,
      )
      fileStored = String(stored.id)
      fileName = stored.fileName
      fileMime = stored.mimeType
      fileSize = stored.sizeBytes
    } else if (b.file_id && Number(b.file_id) > 0) {
      const att = q.get<{ id: number; file_name: string; mime: string | null; size: number | null; created_by: number | null }>(
        `SELECT id, file_name, mime, size, created_by FROM attachments WHERE id = ? AND deleted_at IS NULL`,
        Number(b.file_id),
      )
      // Sharing a file into a chat lets every member open it, so only its uploader or an Owner may share it by id.
      // (Forwarding a message that already carries a file goes through the forward route.)
      if (att && Number(att.created_by) !== Number(user.id) && (user.party_id || !user.isOwner)) {
        throw forbidden('You can only share files you added yourself')
      }
      if (att) {
        fileStored = String(att.id)
        fileName = att.file_name
        fileMime = att.mime || b.file_mime || 'application/octet-stream'
        fileSize = Number(att.size ?? b.file_size ?? 0)
      }
    }

    const rawText = String(b.body ?? '').trim()
    if (!rawText && !fileStored) throw bad('Message text or attachment is required')
    const text = rawText || (fileName ? `📎 ${fileName}` : '')
    const inferredKind =
      b.kind ||
      (fileMime?.startsWith('image/')
        ? 'image'
        : fileMime?.startsWith('audio/')
          ? 'audio'
          : fileStored
            ? 'document'
            : 'text')

    let replyToId: number | null = null
    if (b.reply_to_id) {
      const parent = q.get<{ id: number }>(
        `SELECT id FROM chat_messages WHERE id = ? AND thread_id = ?`,
        Number(b.reply_to_id),
        threadId,
      )
      if (parent) replyToId = parent.id
    }

    const now = nowIso()
    const mid = q.insert(
      `INSERT INTO chat_messages(
         thread_id, user_id, kind, body, reply_to_id, forwarded,
         file_stored, file_name, file_mime, file_size, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      threadId,
      user.id,
      inferredKind,
      text.slice(0, 4000),
      replyToId,
      b.forwarded ? 1 : 0,
      fileStored,
      fileName,
      fileMime,
      fileSize,
      now,
    )

    // Sender has read & delivered up to their own message; unarchive thread for active conversation
    q.run(
      `UPDATE chat_members SET last_read_id = ?, last_delivered_id = ?, archived = 0 WHERE thread_id = ? AND user_id = ?`,
      mid,
      mid,
      threadId,
      user.id,
    )
    q.run(`UPDATE chat_members SET archived = 0 WHERE thread_id = ?`, threadId)

    const enrichedMsg = enrichThreadMessages(threadId, user.id, 15).find(m => Number(m.id) === mid)
    const payload = {
      type: 'message',
      threadId,
      messageId: mid,
      userId: user.id,
      senderName: user.name,
      kind: inferredKind,
      body: text,
      createdAt: now,
      message: enrichedMsg,
    }

    const members = q.all<{ user_id: number; muted: number | null }>(
      `SELECT user_id, muted FROM chat_members WHERE thread_id = ?`,
      threadId,
    )
    for (const m of members) {
      void pgPubSub.publish(`chat:${liveScope()}:${m.user_id}`, payload)
      if (Number(m.user_id) !== Number(user.id) && !m.muted) {
        notify(
          m.user_id,
          `Message from ${user.name}`,
          text.slice(0, 120),
          `/inside`,
          'chat',
          `chat:${mid}:${m.user_id}`,
        )
      }
    }

    reply.code(201)
    return { ok: true, id: mid, message: enrichedMsg ?? payload }
  })

  // 7. Mark Thread Read (WhatsApp Double Blue/Emerald Read Ticks)
  app.post('/api/chat/threads/:id/read', async req => {
    const user = req.user!
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember) throw forbidden('Not a member of this thread')

    const b = body<{ messageId?: number }>(req)
    const maxId =
      (b.messageId && Number(b.messageId) > 0 ? Number(b.messageId) : null) ??
      q.val<number>(`SELECT MAX(id) FROM chat_messages WHERE thread_id = ?`, threadId) ??
      0

    q.run(
      `UPDATE chat_members
       SET last_read_id = CASE WHEN COALESCE(last_read_id, 0) < ? THEN ? ELSE last_read_id END,
           last_delivered_id = CASE WHEN COALESCE(last_delivered_id, 0) < ? THEN ? ELSE last_delivered_id END
       WHERE thread_id = ? AND user_id = ?`,
      maxId,
      maxId,
      maxId,
      maxId,
      threadId,
      user.id,
    )

    publishToThreadMembers(
      threadId,
      {
        type: 'receipt',
        kind: 'read',
        threadId,
        userId: user.id,
        userName: user.name,
        lastReadId: maxId,
        at: nowIso(),
      },
      user.id,
    )
    return { ok: true, threadId, lastReadId: maxId }
  })

  // 8. Ephemeral Typing Indicator
  app.post('/api/chat/threads/:id/typing', async req => {
    const user = req.user!
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember) throw forbidden('Not a member of this thread')
    const b = body<{ isTyping?: boolean }>(req)
    publishToThreadMembers(
      threadId,
      {
        type: 'typing',
        threadId,
        userId: user.id,
        userName: user.name,
        isTyping: b.isTyping !== false,
        at: nowIso(),
      },
      user.id,
    )
    return { ok: true }
  })

  // 9. Per-User Thread Preferences (Pin, Mute, Archive)
  app.patch('/api/chat/threads/:id/prefs', async req => {
    const user = req.user!
    const threadId = idOf((req.params as { id: string }).id)
    const isMember = q.get<any>(`SELECT * FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember) throw forbidden('Not a member of this thread')
    const b = body<{ pinned?: boolean; muted?: boolean; archived?: boolean }>(req)
    const nextPinned = b.pinned !== undefined ? (b.pinned ? 1 : 0) : Number(isMember.pinned || 0)
    const nextMuted = b.muted !== undefined ? (b.muted ? 1 : 0) : Number(isMember.muted || 0)
    const nextArchived = b.archived !== undefined ? (b.archived ? 1 : 0) : Number(isMember.archived || 0)
    q.run(
      `UPDATE chat_members SET pinned = ?, muted = ?, archived = ? WHERE thread_id = ? AND user_id = ?`,
      nextPinned,
      nextMuted,
      nextArchived,
      threadId,
      user.id,
    )
    return {
      ok: true,
      prefs: {
        pinned: Boolean(nextPinned),
        muted: Boolean(nextMuted),
        archived: Boolean(nextArchived),
      },
    }
  })

  // 10. Manage Group Members (Add / Remove Internal or External Collaborators)
  app.post('/api/chat/threads/:id/members', async req => {
    const user = req.user!
    if (user.party_id) throw forbidden('Only internal Betterway staff can manage group members')
    const threadId = idOf((req.params as { id: string }).id)
    const thread = q.get<any>(`SELECT * FROM chat_threads WHERE id = ?`, threadId)
    if (!thread) throw notFound('Chat thread not found')
    if (thread.kind === 'dm') throw bad('Cannot add or remove members on a 1:1 direct thread')
    const isMember = q.get<any>(`SELECT * FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, user.id)
    if (!isMember && !user.isOwner) throw forbidden('Not a member of this group')

    const b = body<{ action?: 'add' | 'remove'; userIds?: number[] }>(req)
    const action = b.action === 'remove' ? 'remove' : 'add'
    const ids = Array.isArray(b.userIds) ? b.userIds.map(Number).filter(n => n > 0) : []
    const now = nowIso()

    for (const uid of ids) {
      if (action === 'add') {
        q.run(
          `INSERT INTO chat_members(thread_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?) ON CONFLICT DO NOTHING`,
          threadId,
          uid,
          now,
        )
      } else if (uid !== Number(thread.created_by)) {
        q.run(`DELETE FROM chat_members WHERE thread_id = ? AND user_id = ?`, threadId, uid)
      }
    }

    publishToThreadMembers(threadId, { type: 'members_updated', threadId, byUserId: user.id, at: now })
    const updated = enrichChatThreadsForUser(user.id).find(t => Number(t.id) === threadId)
    return { ok: true, thread: updated }
  })

  // 11. Toggle Emoji Reaction on Message
  app.post('/api/chat/messages/:id/react', async req => {
    const user = req.user!
    const messageId = idOf((req.params as { id: string }).id)
    const msg = q.get<{ id: number; thread_id: number; deleted_at: string | null }>(
      `SELECT id, thread_id, deleted_at FROM chat_messages WHERE id = ?`,
      messageId,
    )
    if (!msg) throw notFound('Message not found')
    if (msg.deleted_at) throw bad('Cannot react to a deleted message')
    const isMember = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, msg.thread_id, user.id)
    if (!isMember) throw forbidden('Not a member of this thread')

    const emoji = String(body<{ emoji?: string }>(req).emoji ?? '👍').trim().slice(0, 12) || '👍'
    const existing = q.get<{ emoji: string }>(
      `SELECT emoji FROM chat_reactions WHERE message_id = ? AND user_id = ?`,
      messageId,
      user.id,
    )

    let active = true
    if (existing && existing.emoji === emoji) {
      q.run(`DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ?`, messageId, user.id)
      active = false
    } else {
      q.run(
        `INSERT INTO chat_reactions(message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji`,
        messageId,
        user.id,
        emoji,
        nowIso(),
      )
    }

    publishToThreadMembers(msg.thread_id, {
      type: 'reaction',
      threadId: msg.thread_id,
      messageId,
      userId: user.id,
      emoji,
      active,
      at: nowIso(),
    })
    return { ok: true, active, emoji }
  })

  // 12. Edit Sent Message
  app.patch('/api/chat/messages/:id', async req => {
    const user = req.user!
    const messageId = idOf((req.params as { id: string }).id)
    const msg = q.get<{ id: number; thread_id: number; user_id: number; deleted_at: string | null }>(
      `SELECT id, thread_id, user_id, deleted_at FROM chat_messages WHERE id = ?`,
      messageId,
    )
    if (!msg) throw notFound('Message not found')
    if (msg.deleted_at) throw bad('Cannot edit a deleted message')
    if (Number(msg.user_id) !== Number(user.id)) throw forbidden('You can only edit your own messages')

    const nextBody = String(body<{ body?: string }>(req).body ?? '').trim()
    if (!nextBody) throw bad('Edited message text is required')
    const now = nowIso()
    q.run(`UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?`, nextBody.slice(0, 4000), now, messageId)

    publishToThreadMembers(msg.thread_id, {
      type: 'message_updated',
      threadId: msg.thread_id,
      messageId,
      body: nextBody,
      editedAt: now,
    })
    return { ok: true, id: messageId, body: nextBody, edited_at: now }
  })

  // 13. Delete Message for Everyone (WhatsApp Tombstone)
  app.delete('/api/chat/messages/:id', async req => {
    const user = req.user!
    const messageId = idOf((req.params as { id: string }).id)
    const msg = q.get<{ id: number; thread_id: number; user_id: number }>(
      `SELECT id, thread_id, user_id FROM chat_messages WHERE id = ?`,
      messageId,
    )
    if (!msg) throw notFound('Message not found')
    if (Number(msg.user_id) !== Number(user.id) && (user.party_id || !user.isOwner)) {
      throw forbidden('You can only delete your own messages')
    }
    const now = nowIso()
    q.run(
      `UPDATE chat_messages
       SET body = '', deleted_at = ?, file_stored = NULL, file_name = NULL, file_mime = NULL, file_size = NULL
       WHERE id = ?`,
      now,
      messageId,
    )
    q.run(`DELETE FROM chat_reactions WHERE message_id = ?`, messageId)

    publishToThreadMembers(msg.thread_id, {
      type: 'message_deleted',
      threadId: msg.thread_id,
      messageId,
      deletedAt: now,
    })
    return { ok: true, id: messageId, deleted_at: now }
  })

  // 14. Forward Message to One or More Threads
  app.post('/api/chat/messages/:id/forward', async req => {
    const user = req.user!
    const messageId = idOf((req.params as { id: string }).id)
    const src = q.get<Record<string, any>>(`SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL`, messageId)
    if (!src) throw notFound('Source message not found')
    const canReadSrc = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, src.thread_id, user.id)
    if (!canReadSrc && (user.party_id || !user.isOwner)) throw forbidden('Not a member of source thread')

    const b = body<{ threadIds?: number[] }>(req)
    const targets = Array.isArray(b.threadIds)
      ? [...new Set(b.threadIds.map(Number).filter(n => n > 0))]
      : []
    if (!targets.length) throw bad('Select at least one destination chat')

    const now = nowIso()
    const createdIds: number[] = []
    for (const tid of targets) {
      const canWriteTarget = q.get(`SELECT thread_id FROM chat_members WHERE thread_id = ? AND user_id = ?`, tid, user.id)
      if (!canWriteTarget) continue
      const mid = q.insert(
        `INSERT INTO chat_messages(
           thread_id, user_id, kind, body, forwarded,
           file_stored, file_name, file_mime, file_size, created_at
         ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        tid,
        user.id,
        src.kind || 'text',
        String(src.body || '').slice(0, 4000),
        src.file_stored || null,
        src.file_name || null,
        src.file_mime || null,
        src.file_size || null,
        now,
      )
      createdIds.push(mid)
      q.run(
        `UPDATE chat_members SET last_read_id = ?, last_delivered_id = ?, archived = 0 WHERE thread_id = ? AND user_id = ?`,
        mid,
        mid,
        tid,
        user.id,
      )
      publishToThreadMembers(tid, {
        type: 'message',
        threadId: tid,
        messageId: mid,
        userId: user.id,
        senderName: user.name,
        forwarded: true,
        body: src.body || '',
        createdAt: now,
      })
    }

    return { ok: true, forwardedCount: createdIds.length, messageIds: createdIds }
  })

  // 15. Persistent External Client / Partner WhatsApp Lines
  app.get('/api/chat/whatsapp', async req => {
    const threads = listExternalWhatsAppThreadsForUser(req.user!)
    return { ok: true, threads }
  })

  app.get('/api/chat/whatsapp/:target', async req => {
    const target = (req.params as { target: string }).target
    const thread = getExternalWhatsAppThreadForUser(req.user!, target)
    return { ok: true, thread, messages: thread.messages }
  })

  app.post('/api/chat/whatsapp/:target', async (req, reply) => {
    const target = (req.params as { target: string }).target
    const b = body<{
      mode?: 'WHATSAPP' | 'INTERNAL_NOTE' | 'PBX_SMS'
      body?: string
      text?: string
      contactName?: string
      attachment_base64?: string
      file_name?: string
      file_mime?: string
    }>(req)
    const res = await appendExternalWhatsAppMessage(req.user!, target, b)
    reply.code(201)
    return { ok: true, thread: res.thread, message: res.message }
  })

  // 16. Live Chat SSE Stream
  app.get('/api/chat/stream', async (req, reply) => {
    const user = req.user!
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId: user.id, at: nowIso() })}\n\n`)
    const unsub = pgPubSub.subscribe(`chat:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: chat\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 55_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsub()
    })
  })

  // 17. Personal Notifications
  app.get('/api/notifications', async req => {
    const items = q.all(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 120`,
      req.user!.id,
    )
    return { ok: true, notifications: items }
  })

  app.post('/api/notifications/read-all', async req => {
    q.run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, nowIso(), req.user!.id)
    return { ok: true }
  })

  app.post('/api/notifications/:id/read', async req => {
    const id = idOf((req.params as { id: string }).id)
    q.run(`UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?`, nowIso(), id, req.user!.id)
    return { ok: true }
  })

  app.get('/api/notifications/stream', async (req, reply) => {
    const user = req.user!
    reply.hijack()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ ok: true, userId: user.id })}\n\n`)
    const unsub = pgPubSub.subscribe(`notify:${liveScope()}:${user.id}`, ev => {
      reply.raw.write(`event: notification\ndata: ${JSON.stringify(ev)}\n\n`)
    })
    // Staff pages also refresh when records change (names of areas only). Outside collaborators never learn when.
    const unsubData =
      user.party_id || isExternalInsideCollaborator(user)
        ? () => {}
        : pgPubSub.subscribe(liveDataChannel(), ev => {
            reply.raw.write(`event: data\ndata: ${JSON.stringify(ev)}\n\n`)
          })
    const hb = setInterval(() => {
      reply.raw.write(`: keepalive ${Date.now()}\n\n`)
    }, 55_000)
    hb.unref()
    req.raw.on('close', () => {
      clearInterval(hb)
      unsub()
      unsubData()
    })
  })
}
