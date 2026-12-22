/**
 * Turns validation problems (zod issues) into short sentences a person can act on, e.g.
 * "Email must be a valid email address" instead of "email: Invalid email address".
 */

type Issue = {
  code?: string
  path?: PropertyKey[]
  message?: string
  origin?: string
  format?: string
  expected?: string
  minimum?: number | bigint
  maximum?: number | bigint
  inclusive?: boolean
  values?: unknown[]
  keys?: string[]
}

/** "unit_price_aed" / "unitPrice" → "Unit price AED" / "Unit price". */
export function fieldLabel(path: PropertyKey[] | undefined): string {
  const last = [...(path ?? [])].reverse().find(p => typeof p === 'string') as string | undefined
  if (!last) return ''
  const words = last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase()
  if (!words) return ''
  const fixed = words.replace(
    /\b(id|url|aed|qr|pin|otp|iban|vat|trn|dld|dul|det|cbuae|fol|noc|dbr|ltv|eibor)\b/g,
    w => w.toUpperCase(),
  )
  return fixed.charAt(0).toUpperCase() + fixed.slice(1)
}

const KIND: Record<string, string> = {
  string: 'text',
  number: 'a number',
  int: 'a whole number',
  bigint: 'a whole number',
  boolean: 'yes or no',
  array: 'a list',
  object: 'a set of details',
  date: 'a date',
}

function n(v: number | bigint | undefined): string {
  return v === undefined ? '' : String(v)
}

export function friendlyIssue(issue: Issue): string {
  const label = fieldLabel(issue.path)
  const Field = label || 'This value'
  const raw = String(issue.message || '').trim()
  switch (issue.code) {
    case 'invalid_type': {
      if (/received undefined|received null/i.test(raw)) return `${Field} is required`
      const want = KIND[String(issue.expected || '')]
      return want ? `${Field} must be ${want}` : `${Field} is not valid`
    }
    case 'too_small': {
      const min = Number(issue.minimum ?? 0)
      if (issue.origin === 'string') return min <= 1 ? `${Field} is required` : `${Field} must be at least ${n(issue.minimum)} characters`
      if (issue.origin === 'array' || issue.origin === 'set')
        return min <= 1 ? `${Field} needs at least one entry` : `${Field} needs at least ${n(issue.minimum)} entries`
      if (issue.origin === 'date') return `${Field} is too early`
      return issue.inclusive === false ? `${Field} must be more than ${n(issue.minimum)}` : `${Field} must be at least ${n(issue.minimum)}`
    }
    case 'too_big': {
      if (issue.origin === 'string') return `${Field} must be ${n(issue.maximum)} characters or fewer`
      if (issue.origin === 'array' || issue.origin === 'set') return `${Field} can have at most ${n(issue.maximum)} entries`
      if (issue.origin === 'date') return `${Field} is too late`
      return issue.inclusive === false ? `${Field} must be less than ${n(issue.maximum)}` : `${Field} must be ${n(issue.maximum)} or less`
    }
    case 'invalid_format': {
      switch (issue.format) {
        case 'email':
          return `${Field} must be a valid email address`
        case 'url':
          return `${Field} must be a full web address (https://…)`
        case 'datetime':
        case 'date':
          return `${Field} must be a valid date`
        case 'time':
          return `${Field} must be a valid time`
        case 'uuid':
        case 'cuid':
        case 'cuid2':
        case 'ulid':
          return `${Field} is not a valid reference`
        default:
          return `${Field} is not in the right format`
      }
    }
    case 'invalid_value': {
      const opts = (issue.values ?? []).filter(v => typeof v === 'string' || typeof v === 'number').map(String)
      if (!opts.length) return `${Field} is not a valid choice`
      return opts.length <= 6 ? `${Field} must be one of: ${opts.join(', ')}` : `${Field} is not a valid choice`
    }
    case 'unrecognized_keys':
      return `Unexpected field${(issue.keys?.length ?? 0) > 1 ? 's' : ''}: ${(issue.keys ?? []).join(', ')}`
    case 'not_multiple_of':
      return `${Field} is not a valid amount`
    case 'custom':
      return raw && !/^invalid input$/i.test(raw)
        ? label && !raw.toLowerCase().includes(label.toLowerCase())
          ? `${label}: ${raw}`
          : raw
        : `${Field} is not valid`
    default:
      return label ? `${label}: ${raw || 'not valid'}` : raw || 'Please check the details and try again'
  }
}

/** One message for the whole form (first few problems), plus each problem by field for forms that mark fields. */
export function friendlyValidation(issues: Issue[]): { error: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {}
  const lines: string[] = []
  for (const issue of issues) {
    const msg = friendlyIssue(issue)
    const key = (issue.path ?? []).map(String).join('.')
    if (key && !(key in fields)) fields[key] = msg
    if (!lines.includes(msg)) lines.push(msg)
  }
  const shown = lines.slice(0, 3)
  const more = lines.length - shown.length
  const error = shown.length ? shown.join('. ') + (more > 0 ? ` (and ${more} more)` : '') : 'Please check the details and try again'
  return { error, fields }
}

/** Names of settings, services and protocol details that only the people running the system should read. */
const TECHNICAL =
  /\bBW_[A-Z0-9_]+|\b[A-Z][A-Z0-9]*_(?:SECRET|TOKEN|KEY|URL|UNCONFIGURED|CONFIG)\b|\bHMAC\b|\bX-[A-Z][\w-]+|x-betterway|webhook|github|cloudflare|supabase|postgres|sqlite|\bSQL\b|\bCSRF\b|OAuth|service account|client_email|private_key|end-?point|livekit|\bFCM\b|\bAPNs?\b|VAPID|node_modules|\bE(?:CONN|NOTFOUND|TIMEDOUT|NOENT)\w*|\bR2\b|\bS3\b|base url|api key|access[_ ]token|database/i

/** What a person without a system role is told instead of a technical message. */
export function publicErrorText(status: number, message: string): string {
  if (!TECHNICAL.test(message)) return message
  if (status === 404) return 'Not found'
  if (status === 401 || status === 403) return 'This request was not accepted. Reload the page and sign in again.'
  return 'This is not available right now. Please try again, or tell the Betterway office.'
}
