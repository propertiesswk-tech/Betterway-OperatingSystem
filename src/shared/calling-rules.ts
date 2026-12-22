/**
 * UAE rules for marketing calls and messages (Cabinet Resolutions 56 and 57 of 2024, in force since 27 August 2024),
 * as the calling desk applies them. They cover people who did not ask to hear from us. A reply to a person's own
 * enquiry, or a call to a client with an open case, is not a marketing call.
 */
export const MARKETING_FROM_HOUR = 9
export const MARKETING_TO_HOUR = 18
export const CALLS_PER_DAY = 1
export const CALLS_PER_WEEK = 2

/** The hour in Dubai (UTC+4, no summer time). */
const dubai = (at: Date) => new Date(at.getTime() + 4 * 3_600_000)
export const dubaiDay = (at: Date) => dubai(at).toISOString().slice(0, 10)

export function withinMarketingHours(at: Date = new Date()): boolean {
  const h = dubai(at).getUTCHours()
  return h >= MARKETING_FROM_HOUR && h < MARKETING_TO_HOUR
}

export interface MarketingContact {
  channel: 'call' | 'message'
  /** The result last recorded for this number. */
  status: string
  /** Someone recorded "do not call again" for this number, on any list. */
  doNotContact: boolean
  /** When this number was called in the past week. */
  recentCalls: Date[]
  now?: Date
}

/** Why this number may not be contacted now; empty when it may. */
export function marketingBlock(c: MarketingContact): string {
  const now = c.now ?? new Date()
  if (c.doNotContact || c.status === 'dnc') return 'This person asked us not to call. Do not contact them again.'
  if (c.status === 'not_interested') return 'This person said no. Do not contact them again unless they contact us.'
  if (!withinMarketingHours(now)) return 'Marketing calls and messages are allowed only from 9 am to 6 pm, Dubai time.'
  // A person who asked for a call back is expecting us; the limits are for people who did not answer or hung up.
  if (c.channel === 'message' || ['callback', 'follow_up', 'interested', 'converted'].includes(c.status)) return ''
  const week = c.recentCalls.filter((d) => now.getTime() - d.getTime() < 7 * 86_400_000)
  if (week.filter((d) => dubaiDay(d) === dubaiDay(now)).length >= CALLS_PER_DAY) return 'This number was already called today. One call a day is the limit.'
  if (week.length >= CALLS_PER_WEEK) return 'This number was already called twice this week. That is the limit.'
  return ''
}
