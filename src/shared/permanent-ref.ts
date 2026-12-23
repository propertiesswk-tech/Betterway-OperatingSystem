/**
 * Betterway Mortgages OS — Canonical Permanent Reference Number (`BW-REF-YYYY-XXXXXX`)
 *
 * A single permanent reference number is created once (at Cold Calling conversion or direct Lead creation)
 * and carried unbroken across Leads -> Eligibility & 3-Bank Proposals -> Mortgage Applications & Client Portal ->
 * 12-Step Mortgage Cases -> Bank Submissions / Valuations / FOL / NOC / DLD / Manager’s Cheques ->
 * Commissions, Invoices & Receipts.
 *
 * Backwards-compatible with legacy `BW-LGN-YYYY-XXXXXX` case references.
 */

export const PERMANENT_REF_REGEX = /\bBW-(?:REF|LGN)-\d{4}-[A-Z0-9]{4,10}\b/i
export const PERMANENT_REF_STRICT_REGEX = /^BW-(?:REF|LGN)-\d{4}-[A-Z0-9]{4,10}$/i

// Unambiguous uppercase alphanumeric alphabet (excludes 0/O, 1/I/L)
const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function currentDubaiYear(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dubai',
      year: 'numeric',
    }).formatToParts(new Date())
    return parts.find(p => p.type === 'year')?.value ?? String(new Date().getUTCFullYear())
  } catch {
    return String(new Date().getUTCFullYear())
  }
}

function randomTail(length = 6): string {
  const bytes = new Uint8Array(length)
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  let out = ''
  for (let i = 0; i < length; i++) {
    out += REF_ALPHABET[bytes[i]! % REF_ALPHABET.length]
  }
  return out
}

export function isPermanentRef(val: unknown): boolean {
  if (typeof val !== 'string') return false
  return PERMANENT_REF_STRICT_REGEX.test(val.trim())
}

export function normalizePermanentRef(val: unknown): string | null {
  if (typeof val !== 'string') return null
  const clean = val.trim().toUpperCase()
  if (!PERMANENT_REF_STRICT_REGEX.test(clean)) return null
  return clean
}

export function extractPermanentRef(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const match = PERMANENT_REF_REGEX.exec(text)
  return match ? match[0].toUpperCase() : null
}

/**
 * Generates a unique permanent reference number in `BW-REF-YYYY-XXXXXX` format
 * (or optional `BW-LGN` prefix for legacy callers).
 */
export function generatePermanentRef(
  year?: string | number,
  existing?: ReadonlySet<string>,
  prefix: 'BW-REF' | 'BW-LGN' = 'BW-REF',
): string {
  const y = year ? String(year).trim().slice(0, 4) : currentDubaiYear()
  const safeYear = /^\d{4}$/.test(y) ? y : currentDubaiYear()
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = `${prefix}-${safeYear}-${randomTail(6)}`
    if (!existing || (!existing.has(candidate) && !existing.has(candidate.toLowerCase()))) {
      return candidate
    }
  }
  return `${prefix}-${safeYear}-${randomTail(8)}`
}
