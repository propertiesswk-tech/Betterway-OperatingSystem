/**
 * The button guide. One text for the OS and the phone app: the app keeps an exact copy of this folder.
 * `explainButton` always gives an answer, and tests/button-guide.ts makes sure that every button in the
 * OS has a real one and not only the last, general sentence.
 */
import { BUTTON_RULES, COMMON_BUTTONS } from './buttons'
import { FIELD_KINDS, WORDS } from './fields'
import { PAGE_GUIDES, type PageGuide } from './pages'

export { PAGE_GUIDES, type PageGuide } from './pages'

export interface Explained {
  name: string
  does: string
  when: string
  note: string
  /** 'page' and 'common' are written for this button; 'rule' is worked out from its words; 'none' means nothing is known. */
  from: 'page' | 'common' | 'rule' | 'none'
}

/** "Docs 3/18", "DOCS" and "Docs ( )" are the same button. */
export const plainName = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/’/g, "'")
    .replace(/[0-9٠-٩]+([.,:/][0-9]+)*%?/g, ' ')
    .replace(/[{}()[\]…→←↗✓+*•·×|:"“”<>=]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;–—-]+|[\s,.:;–—-]+$/g, '')
    .toLowerCase()

const matches = (pattern: string, path: string): boolean =>
  pattern.endsWith('*') ? path === pattern.slice(0, -1).replace(/\/$/, '') || path.startsWith(pattern.slice(0, -1)) : path === pattern

export function guideFor(pathname: string): PageGuide | null {
  const path = (pathname.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/'
  // The most exact address wins: "/finance/year-end" before "/finance*".
  let best: PageGuide | null = null
  let length = -1
  for (const g of PAGE_GUIDES)
    for (const p of g.paths)
      if (matches(p, path) && p.length > length) {
        best = g
        length = p.length
      }
  return best
}

const parse = (name: string, text: string, from: Explained['from']): Explained => {
  const [does = '', when = '', note = ''] = text.split('|').map(x => x.trim())
  return { name, does, when, note, from }
}

/** The longest known name this button is, or starts with. */
function lookUp(table: Record<string, string> | undefined, wanted: string): string | null {
  if (!table) return null
  let hit: string | null = null
  let length = 0
  for (const [name, text] of Object.entries(table)) {
    const n = plainName(name)
    if (!n || n.length <= length) continue
    if (wanted === n || (n.length >= 3 && wanted.startsWith(`${n} `))) {
      hit = text
      length = n.length
    }
  }
  return hit
}

/** `menu` holds the names of pages and what they are for, so a button that opens a page is explained by that page. */
export function explainButton(label: string, pathname = '', menu: Record<string, string> = {}): Explained {
  const name = label.replace(/\s+/g, ' ').trim()
  const wanted = plainName(name)
  const page = guideFor(pathname)
  const own = lookUp(page?.buttons, wanted)
  if (own) return parse(name, own, 'page')
  const opens = PAGE_GUIDES.find(g => plainName(g.title) === wanted)?.what || lookUp(menu, wanted)
  if (opens) return parse(name, `Opens this page. ${opens}`, 'page')
  if (/^(mon|tue|wed|thu|fri|sat|sun)[a-z]* ([a-z]{3,9})$|^(today|yesterday|tomorrow)$/.test(wanted)) return parse(name, 'Shows this day.', 'common')
  const common = lookUp(COMMON_BUTTONS, wanted)
  // "Save" also starts "Save the letterhead". A rule that names the thing is better than the short word alone.
  const exact = common && Object.keys(COMMON_BUTTONS).some(k => plainName(k) === wanted)
  if (common && (exact || !BUTTON_RULES.some(([r]) => r.test(wanted)))) return parse(name, common, 'common')
  // The same button on another page, for example inside a window opened from here.
  for (const g of PAGE_GUIDES) {
    const other = g.buttons && Object.entries(g.buttons).find(([k]) => plainName(k) === wanted)
    if (other) return parse(name, other[1], 'page')
  }
  for (const [rule, text] of BUTTON_RULES) {
    // The button's own spelling, so "Export VAT list" does not become "export vat list".
    const m = rule.exec(name.replace(/&amp;/g, '&').replace(/[{}()→←✓…]|\s[0-9]+$/g, ' ').replace(/\s+/g, ' ').trim())
    if (m) return parse(name, text.replace('{x}', (m[1] || '').trim()), 'rule')
  }
  if (common) return parse(name, common, 'common')
  return parse(name, 'Opens this line, so you can see the details. Looking changes nothing.', 'none')
}

export interface FieldLike {
  label: string
  type?: string
  required?: boolean
  help?: string
  options?: (string | { value?: unknown; label?: string })[]
  computed?: boolean
  readonly?: boolean
}

export function explainField(f: FieldLike): string {
  const word = WORDS.find(([r]) => r.test(f.label))?.[1]
  const parts = [f.help || word || '']
  if (f.computed || f.readonly) parts.push('Filled in by the system.')
  else {
    const options = (f.options ?? []).map(o => (typeof o === 'string' ? o : o.label || String(o.value ?? ''))).filter(Boolean)
    if (options.length) parts.push(`Choose one: ${options.slice(0, 8).join(', ')}${options.length > 8 ? ' and more' : ''}.`)
    else if (!f.help && !word) parts.push(FIELD_KINDS[f.type || 'text'] || FIELD_KINDS.text)
    if (f.required) parts.push('Needed: the record cannot be saved without it.')
  }
  return parts.filter(Boolean).join(' ')
}
