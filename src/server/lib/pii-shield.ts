/**
 * UAE PDPL Decree-Law 45/2021 PII Shield:
 * Automatically strips Emirates IDs, IBANs (compact or spaced/hyphenated), UAE/international
 * phone numbers, payment cards, emails & passport refs before any text leaves Betterway's
 * boundary to an external LLM API.
 */
export interface PiiShieldResult {
  sanitized: string
  redactions: number
}

export function scrubPiiForLlm(input: string, onHide?: (value: string, token: string) => string): PiiShieldResult {
  let text = String(input || '')
  let redactions = 0

  const replacePattern = (regex: RegExp, token: string) => {
    text = text.replace(regex, value => {
      redactions += 1
      return onHide ? onHide(value, token) : token
    })
  }

  // 1. UAE Emirates ID (784-YYYY-NNNNNNN-N, dot/space/hyphen delimited, or 15 digits starting with 784)
  replacePattern(/\b784[-.\s]?\d{4}[-.\s]?\d{7}[-.\s]?\d\b/g, '[REDACTED_EID]')

  // 2. UAE & International IBANs — compact or spaced/hyphenated
  replacePattern(/\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]){11,26}\b/gi, '[REDACTED_IBAN]')

  // 3. Email addresses
  replacePattern(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')

  // 4. Payment card numbers (13-19 digits grouped by spaces/hyphens or continuous)
  replacePattern(/\b(?:\d{4}[\s-]){3}\d{1,7}\b|\b\d{13,19}\b/g, '[REDACTED_CARD]')

  // 5. Bank account & passport numbers prefixed by label (before generic phone pass)
  text = text.replace(/\b((?:bank\s+)?account(?:\s*(?:no|number|#))?[:\s]+)(\d{8,20})\b/gi, (_m: string, p1: string, value: string) => {
    redactions += 1
    return `${p1}${onHide ? onHide(value, '[REDACTED_ACCOUNT]') : '[REDACTED_ACCOUNT]'}`
  })
  text = text.replace(/\b(passport(?:\s*(?:no|number|#))?[:\s]+)([A-Z0-9]{6,12})\b/gi, (_m: string, p1: string, value: string) => {
    redactions += 1
    return `${p1}${onHide ? onHide(value, '[REDACTED_PASSPORT]') : '[REDACTED_PASSPORT]'}`
  })

  // 6. UAE & International phone numbers (+971, 00971, +44, +91, local UAE 05x / 04 landline formats)
  replacePattern(/(?<![\w])(?:\+|00)\d{1,3}[\s-]?\(?\d{1,4}\)?[\s-]?\d{3,4}[\s-]?\d{4,6}\b/g, '[REDACTED_PHONE]')
  replacePattern(/\b0(?:5[024568]|[234679])\s*-?\s*\d{3}\s*-?\s*\d{4}\b/g, '[REDACTED_PHONE]')

  return { sanitized: text, redactions }
}

/** Hides personal numbers behind numbered marks and can put them back into the answer that returns. */
export function maskPiiForLlm(input: string): PiiShieldResult & { restore: (answer: string) => string } {
  const hidden: string[] = []
  const res = scrubPiiForLlm(input, value => `{{${hidden.push(value)}}}`)
  return { ...res, restore: answer => answer.replace(/\{\{\s*(\d+)\s*\}\}/g, (mark, n) => hidden[Number(n) - 1] ?? mark) }
}

export const scrubSensitivePii = scrubPiiForLlm
export const redactPiiForExternalLlm = scrubPiiForLlm

export function scrubMessagesForLlm<T extends { role: string; content: string }>(
  messages: T[],
): { messages: T[]; totalRedactions: number } {
  let totalRedactions = 0
  const scrubbed = messages.map(m => {
    const res = scrubPiiForLlm(m.content)
    totalRedactions += res.redactions
    return { ...m, content: res.sanitized }
  })
  return { messages: scrubbed, totalRedactions }
}
