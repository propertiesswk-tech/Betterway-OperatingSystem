import { q } from '../db'

/** Every place a client's name is written on file: table, column and, where a table also holds companies, which rows are clients. */
const NAME_COLUMNS: ReadonlyArray<readonly [table: string, column: string, only?: string]> = [
  ['parties', 'name', 'COALESCE(is_bank_partner, 0) = 0 AND COALESCE(is_vendor, 0) = 0'],
  ['contacts', 'name'],
  ['leads', 'company'],
  ['leads', 'contact_name'],
  ['mortgage_cases', 'client_name'],
  ['mortgage_cases', 'co_borrower_name'],
  ['mortgage_proposals', 'client_name'],
  ['client_mandates', 'client_name'],
  ['client_mandates', 'co_borrower_name'],
  ['partner_referrals', 'client_name'],
  ['whatsapp_messages', 'contact_name'],
  ['cold_calls', 'full_name'],
  ['cold_calls', 'contact_name'],
]

const words = (name: string) => name.normalize('NFKC').trim().split(/\s+/).filter(Boolean)
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function namesOnFile(): string[] {
  const names = new Set<string>()
  for (const [table, column, only] of NAME_COLUMNS) {
    for (const row of q.all<{ n: string | null }>(`SELECT DISTINCT ${column} AS n FROM ${table} WHERE ${column} IS NOT NULL${only ? ` AND ${only}` : ''}`)) {
      for (const part of String(row.n ?? '').split(',')) if (part.trim().length >= 4) names.add(part.trim())
    }
  }
  return [...names]
}

/** Pieces of a name someone would write: all of it, first and second name, first and last name. */
function spellings(name: string): string[] {
  const w = words(name)
  if (w.length < 2) return w
  return [...new Set([w.join(' '), `${w[0]} ${w[1]}`, `${w[0]} ${w[w.length - 1]}`])]
}

/**
 * Hides the names of clients on file before a text goes to an outside AI service.
 * `restore` puts them back into the answer, so staff still read the real name.
 */
export function hideClientNames(...texts: string[]): { texts: string[]; hidden: number; restore: (answer: string) => string } {
  const found: string[] = []
  const all = texts.map(t => t.normalize('NFKC'))
  const lower = all.join('\n').toLowerCase()
  const present = namesOnFile()
    .flatMap(spellings)
    .filter(s => lower.includes(s.toLowerCase().split(' ')[0]!))
    .sort((a, b) => b.length - a.length)
  let out = all
  for (const name of new Set(present)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${words(name).map(escape).join('\\s+')}(?![\\p{L}\\p{N}])`, 'giu')
    if (!out.some(t => re.test(t))) continue
    re.lastIndex = 0
    const mark = `[Client ${found.push(name)}]`
    out = out.map(t => t.replace(re, mark))
  }
  return {
    texts: found.length ? out : texts,
    hidden: found.length,
    restore: answer => answer.replace(/\[Client (\d+)\]/gi, (mark, n) => found[Number(n) - 1] ?? mark),
  }
}
