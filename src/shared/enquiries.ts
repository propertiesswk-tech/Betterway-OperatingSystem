/** The enquiry inbox: everything people outside the office send us, by where it came from. Shared by the OS and the app. */
export const ENQUIRY_SOURCES = {
  website_form: { label: 'Website form', alert: 'New website enquiry' },
  hub_form: { label: 'Question from the Hub', alert: 'New question from the Hub' },
  website_chat: { label: 'Website live chat', alert: 'Live chat message' },
  application: { label: 'Online mortgage application', alert: 'New online mortgage application' },
  partner_message: { label: 'Partner message', alert: 'Message from a partner' },
  partner_referral: { label: 'Client sent by a partner', alert: 'New client from a partner' },
  partner_application: { label: 'New partner request', alert: 'Someone wants to become a partner' },
  client_message: { label: 'Client portal message', alert: 'Message from a client' },
} as const

export type EnquirySource = keyof typeof ENQUIRY_SOURCES
export type EnquiryStatus = 'New' | 'In progress' | 'Closed'

/** How a person who has no online inbox (a website form) was answered. */
export const ENQUIRY_ANSWER_WAYS = ['Phone call', 'WhatsApp', 'E-mail', 'Met in person'] as const
export type EnquiryAnswerWay = (typeof ENQUIRY_ANSWER_WAYS)[number]

/** Someone waiting this long without an answer is alerted again, and then every hour up to the limit. */
export const ENQUIRY_REMINDER_MINUTES = 60
export const ENQUIRY_MAX_REMINDERS = 6

export interface EnquiryThreadDto {
  id: number
  source: EnquirySource
  sourceLabel: string
  subject: string
  name: string
  phone: string
  email: string
  page: string
  status: EnquiryStatus
  assignedTo: number | null
  assignedName: string
  lastMessage: string
  lastMessageAt: string
  lastFrom: 'in' | 'out'
  /** Set while the person is waiting for an answer. */
  waitingSince: string | null
  reminders: number
  leadId: number | null
  caseId: number | null
  partnerId: number | null
  /** What a reply typed here does: reaches them online, or only records how they were answered. */
  replyOnline: boolean
  createdAt: string
}

export interface EnquiryMessageDto {
  id: number
  direction: 'in' | 'out' | 'note'
  source: string
  author: string
  body: string
  at: string
}

export function waitingLabel(since: string | null, now = Date.now()): string {
  if (!since) return ''
  const min = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
  if (min < 1) return 'Waiting: just now'
  if (min < 60) return `Waiting ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `Waiting ${h} h ${min % 60} min`
  const d = Math.floor(h / 24)
  return `Waiting ${d} day${d === 1 ? '' : 's'}`
}
