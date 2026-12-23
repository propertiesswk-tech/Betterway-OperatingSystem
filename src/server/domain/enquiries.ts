// The enquiry inbox: one conversation per person who writes to us from the website, live chat, the Partner Hub or the
// client portal. Every new message alerts the people who answer enquiries at once; anyone still waiting an hour later
// is alerted again. An answer given anywhere (here, on the case, or as a follow-up on the lead) stops the reminder.
import { loadUser, type SessionUser } from '../auth'
import { q, tx } from '../db'
import { pingEntityChange } from '../lib/live-data'
import { userHasRbacPermission } from '../lib/rbac-enforce'
import { notify } from '../notify'
import { nowIso } from '../util'
import {
  ENQUIRY_MAX_REMINDERS,
  ENQUIRY_REMINDER_MINUTES,
  ENQUIRY_SOURCES,
  type EnquiryMessageDto,
  type EnquirySource,
  type EnquiryThreadDto,
} from '../../shared/enquiries'

export const ENQUIRY_DESK = 'crm.enquiries_desk'
type Row = Record<string, any>
const cut = (v: unknown, max: number) => String(v ?? '').replace(/\0/g, '').trim().slice(0, max)

/** Everyone who answers enquiries: the marketing and IT team, HR, the managers, the office admin and the Owners. */
export function enquiryHandlers(): SessionUser[] {
  return q
    .all<{ id: number }>(`SELECT id FROM users WHERE deleted_at IS NULL AND active = 1 AND party_id IS NULL ORDER BY id`)
    .map(r => loadUser(Number(r.id)))
    .filter((u): u is SessionUser => Boolean(u) && userHasRbacPermission(u, ENQUIRY_DESK))
}

const linkTo = (id: number) => `/enquiries?open=${id}`
const changed = () => pingEntityChange('enquiry_threads', 'update')

export interface InboundEnquiry {
  /** One conversation per key: `chat:<session>`, `lead:<id>`, `case:<id>`, `partner:<id>`, `partner-app:<id>`. */
  key: string
  source: EnquirySource
  subject?: string
  name?: string
  phone?: string
  email?: string
  page?: string
  locale?: string
  leadId?: number | null
  caseLoginId?: number | null
  partnerId?: number | null
  message: string
  /** People already told about this message another way. */
  alreadyTold?: Iterable<number>
}

/** Someone outside wrote to us: keep it in their conversation and tell whoever answers it. */
export function receiveEnquiry(e: InboundEnquiry): { threadId: number; messageId: number } {
  const now = nowIso()
  const key = cut(e.key, 120)
  const body = cut(e.message, 4000) || '(no message)'
  const res = tx(() => {
    q.run(
      `INSERT INTO enquiry_threads(thread_key, source, subject, contact_name, contact_phone, contact_email, page, locale, last_message, last_message_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(thread_key) DO NOTHING`,
      key, e.source, cut(e.subject, 200), cut(e.name, 120), cut(e.phone, 40), cut(e.email, 160), cut(e.page, 200), cut(e.locale, 12), '', now, now, now,
    )
    const t = q.get<Row>(`SELECT * FROM enquiry_threads WHERE thread_key = ?`, key)!
    const wasWaiting = Boolean(t.waiting_since)
    q.run(
      `UPDATE enquiry_threads SET source = ?, subject = ?, contact_name = ?, contact_phone = ?, contact_email = ?, page = ?, locale = ?,
         lead_id = ?, case_login_id = ?, partner_id = ?, status = ?, last_message = ?, last_message_at = ?, last_from = 'in',
         waiting_since = ?, reminders = ?, closed_at = NULL, closed_by = '', updated_at = ? WHERE id = ?`,
      e.source, cut(e.subject, 200) || t.subject, cut(e.name, 120) || t.contact_name, cut(e.phone, 40) || t.contact_phone, cut(e.email, 160) || t.contact_email,
      cut(e.page, 200) || t.page, cut(e.locale, 12) || t.locale,
      e.leadId ?? t.lead_id ?? null, e.caseLoginId ?? t.case_login_id ?? null, e.partnerId ?? t.partner_id ?? null,
      t.assigned_to ? 'In progress' : 'New', body.slice(0, 400), now, t.waiting_since || now, wasWaiting ? t.reminders : 0, now, t.id,
    )
    const messageId = q.insert(
      `INSERT INTO enquiry_messages(thread_id, direction, source, author_name, body, created_at) VALUES (?, 'in', ?, ?, ?, ?)`,
      t.id, e.source, cut(e.name, 120) || t.contact_name || 'Visitor', body, now,
    )
    // Several chat lines typed within a minute are one alert; the conversation itself still updates line by line.
    const quiet = wasWaiting && Date.now() - Date.parse(String(t.last_message_at)) < 60_000
    return { thread: q.get<Row>(`SELECT * FROM enquiry_threads WHERE id = ?`, t.id)!, messageId, quiet }
  })
  const t = res.thread
  if (!res.quiet) {
    const told = new Set([...(e.alreadyTold ?? [])].map(Number))
    const to = t.assigned_to ? [Number(t.assigned_to)] : enquiryHandlers().map(u => Number(u.id))
    for (const id of to) {
      if (told.has(id)) continue
      notify(id, ENQUIRY_SOURCES[e.source].alert, `${t.contact_name || 'Visitor'}: ${body.slice(0, 220)}`, linkTo(t.id), 'enquiry', `enquiry:${res.messageId}:${id}`)
    }
  }
  changed()
  return { threadId: Number(t.id), messageId: res.messageId }
}

/** An answer from our side. Stops the reminder; the first person to answer takes the conversation. */
export function answerEnquiry(threadId: number, by: { id: number; name: string }, message: string, opts: { source?: string } = {}): number {
  const now = nowIso()
  const body = cut(message, 4000)
  const id = tx(() => {
    const t = q.get<Row>(`SELECT * FROM enquiry_threads WHERE id = ?`, threadId)!
    q.run(
      `UPDATE enquiry_threads SET last_message = ?, last_message_at = ?, last_from = 'out', waiting_since = NULL, reminders = 0, status = 'In progress',
         first_reply_at = COALESCE(first_reply_at, ?), first_reply_by = CASE WHEN first_reply_by = '' THEN ? ELSE first_reply_by END,
         assigned_to = COALESCE(assigned_to, ?), assigned_name = CASE WHEN assigned_to IS NULL THEN ? ELSE assigned_name END, updated_at = ? WHERE id = ?`,
      body.slice(0, 400), now, now, by.name, by.id, by.name, now, t.id,
    )
    return q.insert(
      `INSERT INTO enquiry_messages(thread_id, direction, source, author_id, author_name, body, created_at) VALUES (?, 'out', ?, ?, ?, ?, ?)`,
      t.id, opts.source ?? '', by.id, by.name, body, now,
    )
  })
  changed()
  return id
}

/** The client was answered on the case itself, or the lead was followed up: their conversation here is answered too. */
export function answeredElsewhere(match: { leadId?: number; caseLoginId?: number; key?: string }, by: { id: number; name: string }, message: string, source: string): void {
  const rows = match.key
    ? q.all<{ id: number }>(`SELECT id FROM enquiry_threads WHERE thread_key = ? AND waiting_since IS NOT NULL`, match.key)
    : match.caseLoginId
      ? q.all<{ id: number }>(`SELECT id FROM enquiry_threads WHERE case_login_id = ? AND thread_key LIKE 'case:%'`, match.caseLoginId)
      : q.all<{ id: number }>(`SELECT id FROM enquiry_threads WHERE lead_id = ? AND waiting_since IS NOT NULL`, match.leadId ?? 0)
  for (const r of rows) answerEnquiry(Number(r.id), by, message, { source })
}

/** People still waiting an hour after they wrote: everyone who answers enquiries is alerted again, then every hour. */
export function remindUnansweredEnquiries(nowMs = Date.now()): number {
  let sent = 0
  const oldest = new Date(nowMs - ENQUIRY_REMINDER_MINUTES * 60_000).toISOString()
  const rows = q.all<Row>(
    `SELECT * FROM enquiry_threads WHERE waiting_since IS NOT NULL AND waiting_since <= ? AND status <> 'Closed' AND reminders < ? ORDER BY waiting_since LIMIT 100`,
    oldest, ENQUIRY_MAX_REMINDERS,
  )
  for (const t of rows) {
    const hours = Math.floor((nowMs - Date.parse(String(t.waiting_since))) / (ENQUIRY_REMINDER_MINUTES * 60_000))
    if (hours <= Number(t.reminders)) continue
    // Only one server sends each hour's reminder.
    const claimed = q.run(`UPDATE enquiry_threads SET reminders = ? WHERE id = ? AND reminders = ? AND waiting_since IS NOT NULL`, Math.min(hours, ENQUIRY_MAX_REMINDERS), t.id, t.reminders)
    if (!claimed.changes) continue
    const people = new Map(enquiryHandlers().map(u => [Number(u.id), true]))
    if (t.assigned_to) people.set(Number(t.assigned_to), true)
    const who = t.contact_name || 'Someone'
    for (const id of people.keys()) {
      notify(
        id,
        `Not answered for ${hours} hour${hours === 1 ? '' : 's'}: ${who}`,
        `${ENQUIRY_SOURCES[t.source as EnquirySource]?.label ?? 'Enquiry'}${t.assigned_name ? ` · with ${t.assigned_name}` : ' · nobody has taken it'}: ${String(t.last_message).slice(0, 180)}`,
        linkTo(t.id), 'enquiry_late', `enquiry-late:${t.id}:${t.waiting_since}:${hours}:${id}`,
      )
    }
    sent++
  }
  return sent
}

/** Whether what we type here reaches the person: live chat, a partner with portal access, or a client with a portal. */
export function repliesOnline(t: Row): boolean {
  if (String(t.thread_key).startsWith('chat:') || t.case_login_id) return true
  return String(t.thread_key).startsWith('partner:')
}

export function threadDto(t: Row): EnquiryThreadDto {
  const source = (t.source in ENQUIRY_SOURCES ? t.source : 'website_form') as EnquirySource
  return {
    id: Number(t.id), source, sourceLabel: ENQUIRY_SOURCES[source].label, subject: String(t.subject || ''),
    name: String(t.contact_name || 'Visitor'), phone: String(t.contact_phone || ''), email: String(t.contact_email || ''), page: String(t.page || ''),
    status: t.status, assignedTo: t.assigned_to ? Number(t.assigned_to) : null, assignedName: String(t.assigned_name || ''),
    lastMessage: String(t.last_message || ''), lastMessageAt: String(t.last_message_at), lastFrom: t.last_from === 'out' ? 'out' : 'in',
    waitingSince: t.waiting_since ? String(t.waiting_since) : null, reminders: Number(t.reminders || 0),
    leadId: t.lead_id ? Number(t.lead_id) : null, caseId: t.case_login_id ? Number(t.case_login_id) : null, partnerId: t.partner_id ? Number(t.partner_id) : null,
    replyOnline: repliesOnline(t), createdAt: String(t.created_at),
  }
}

export function threadMessages(threadId: number, opts: { after?: number; notes?: boolean } = {}): EnquiryMessageDto[] {
  return q
    .all<Row>(
      `SELECT * FROM enquiry_messages WHERE thread_id = ? AND id > ? ${opts.notes === false ? `AND direction <> 'note'` : ''} ORDER BY id DESC LIMIT 300`,
      threadId, opts.after ?? 0,
    )
    .reverse()
    .map(m => ({ id: Number(m.id), direction: m.direction, source: String(m.source || ''), author: String(m.author_name || ''), body: String(m.body), at: String(m.created_at) }))
}
