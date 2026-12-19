// Outgoing email through the SMTP server set in Settings (or SMTP_* environment variables).
// When SMTP is not set, nothing is sent: callers log the email and the coordinator uses "Open in Mail".
import nodemailer from 'nodemailer'
import { inDemo } from '../db'
import { loadSettings } from '../settings'

export interface OutgoingMail {
  to: string
  subject: string
  text: string
  replyTo?: string
  fromName?: string
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>
}

export interface MailResult {
  sent: boolean
  messageId?: string
  error?: string
}

function smtpSettings() {
  const s = loadSettings()
  return {
    host: String(s.smtp_host || '').trim(),
    port: Number(s.smtp_port) || 587,
    user: String(s.smtp_user || '').trim(),
    pass: String(s.smtp_pass || ''),
    from: String(s.smtp_from || s.smtp_user || '').trim(),
    secure: s.smtp_secure === true || s.smtp_secure === 'true' || s.smtp_secure === 1,
  }
}

/** True when an SMTP server and a sender address are set. */
export function mailConfigured(): boolean {
  const s = smtpSettings()
  return !!s.host && !!s.from
}

export async function sendMail(mail: OutgoingMail): Promise<MailResult> {
  if (!mailConfigured()) return { sent: false, error: 'SMTP is not set up' }
  // The demo workspace (and any database other than the live one) never emails real banks.
  if (inDemo()) return { sent: false, error: 'Email is not sent from the demo workspace' }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.to.trim())) return { sent: false, error: 'No valid recipient address' }
  const s = smtpSettings()
  try {
    const transport = nodemailer.createTransport({
      host: s.host,
      port: s.port,
      secure: s.secure,
      auth: s.user ? { user: s.user, pass: s.pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    })
    const info = await transport.sendMail({
      from: mail.fromName ? { name: mail.fromName, address: s.from } : s.from,
      to: mail.to.trim(),
      replyTo: mail.replyTo || undefined,
      subject: mail.subject,
      text: mail.text,
      attachments: mail.attachments,
    })
    return { sent: true, messageId: info.messageId }
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message.slice(0, 300) : 'Send failed' }
  }
}
