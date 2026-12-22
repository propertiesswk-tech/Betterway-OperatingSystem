/**
 * Reads a statement from where the words sit on the page, for any bank's layout and any language.
 *
 * 1. Words are grouped into rows, and the money amounts into columns by their position.
 * 2. Every way of naming the columns (debit, credit, one amount column, balance) and both orders (oldest or newest
 *    first) is tried against the bank's own running balance; the one that makes the most lines add up is used.
 *    The printed headings settle a tie, and decide alone when the statement has no running balance.
 * 3. Lines without a date of their own (banks print the day once), dates without a year, wrapped descriptions,
 *    headings repeated on each page and totals are handled. Nothing is dropped silently: see `warnings`.
 *
 * Spreadsheets use the same reader: each cell is a word at its column.
 */
import { findDate, MONTH_ALT, monthOf, normalizeDigits, parseStatementPeriod, type StatementPeriod } from './statement-text'
import { detectLanguage, headingRole, type ColumnRole, type StatementLanguage } from './statement-lexicon'

export interface Word {
  text: string
  x0: number
  x1: number
  /** Top and bottom, growing downwards. */
  y0: number
  y1: number
  /** A whole spreadsheet cell: never split or joined with its neighbours. */
  cell?: boolean
  /** Exact cell value, when the displayed text rounds it. */
  num?: number
  /** Exact cell date. */
  iso?: string
}

export interface DocPage {
  n: number
  width: number
  height: number
  words: Word[]
  /** Read optically (scan or photo). */
  ocr?: boolean
}

export interface LayoutLine {
  date: string
  description: string
  debit: number
  credit: number
  balance: number | null
  /** The line as printed, columns included. */
  printed: string
  page: number
  /** Whether it is a debit or a credit could not be confirmed. */
  uncertain: boolean
  /** The reader fixed a misread figure from the running balance: what was read, and what it became. */
  corrected?: string
}

export interface LayoutResult {
  lines: LayoutLine[]
  openingBalance: number | null
  currency: string
  language: StatementLanguage
  period: StatementPeriod | null
  /** Lines the running balance confirms, out of those it could check. */
  verified: number
  checkable: number
  /** How the columns were named, for the notes: headings, arithmetic or words. */
  basis: 'headings' | 'arithmetic' | 'words' | 'none'
  /** Money amounts that sit in the transaction area but on no line that could be read. */
  unread: string[]
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFEFC]/
const r2 = (n: number) => Math.round(n * 100) / 100

// ---------------------------------------------------------------- currency

const CURRENCIES: Array<[string, RegExp]> = [
  ['AED', /\bAED\b|\bDHS?\b|درهم|د\.إ/gi], ['USD', /\bUSD\b|US\$|دولار/gi], ['EUR', /\bEUR\b|€/gi], ['GBP', /\bGBP\b|£/gi],
  ['SAR', /\bSAR\b|ريال سعودي|ر\.س/gi], ['QAR', /\bQAR\b|ريال قطري/gi], ['KWD', /\bKWD\b|دينار كويتي/gi], ['BHD', /\bBHD\b|دينار بحريني/gi],
  ['OMR', /\bOMR\b|ريال عماني/gi], ['JOD', /\bJOD\b|دينار أردني/gi], ['EGP', /\bEGP\b|جنيه/gi], ['INR', /\bINR\b|₹/gi], ['PKR', /\bPKR\b/gi],
  ['BDT', /\bBDT\b|৳/gi], ['LKR', /\bLKR\b/gi], ['PHP', /\bPHP\b|₱/gi], ['CNY', /\bCNY\b|\bRMB\b|人民币/gi], ['RUB', /\bRUB\b|₽/gi], ['TRY', /\bTRY\b|₺/gi],
  ['CHF', /\bCHF\b/gi], ['CAD', /\bCAD\b/gi], ['AUD', /\bAUD\b/gi], ['SGD', /\bSGD\b/gi], ['HKD', /\bHKD\b/gi], ['ZAR', /\bZAR\b/gi], ['NGN', /\bNGN\b|₦/gi],
  ['KES', /\bKES\b/gi], ['BRL', /\bBRL\b|R\$/gi], ['LBP', /\bLBP\b/gi], ['MAD', /\bMAD\b/gi], ['TND', /\bTND\b/gi],
]
export const CURRENCY_CODES: readonly string[] = CURRENCIES.map(([c]) => c)
const THREE_DECIMALS = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND'])

/** The account's currency: next to the word "currency" when printed, else the one named most. AED when none is. */
export function detectCurrency(text: string): string {
  const label = text.match(/(?:currency|ccy|العملة|devise|moneda|moeda|w[äa]hrung|valuta|para birimi|d[öo]viz|валюта|मुद्रा|币种)[^\n]{0,40}/giu) ?? []
  for (const near of label) {
    const hit = CURRENCIES.map(([c, re]) => [c, near.search(new RegExp(re.source, 'i'))] as const).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1])[0]
    if (hit) return hit[0]
  }
  const counts = CURRENCIES.map(([c, re]) => [c, (text.match(re) ?? []).length] as const).filter(([, n]) => n > 0)
  if (!counts.length) return 'AED'
  counts.sort((a, b) => b[1] - a[1])
  // A UAE account shows foreign card purchases too: dirhams win unless clearly outnumbered.
  const aed = counts.find(([c]) => c === 'AED')?.[1] ?? 0
  if (aed && (aed * 3 >= counts[0]![1] || /\bAE\d{2}/.test(text))) return 'AED'
  return counts[0]![0]
}

// ---------------------------------------------------------------- amounts

export interface Money {
  value: number
  decimals: number
  marker: 'cr' | 'dr' | null
  /** A sign or a marker was printed with it. */
  signed: boolean
}

const MARKERS: Record<string, 'cr' | 'dr'> = {
  cr: 'cr', c: 'cr', credit: 'cr', h: 'cr', 'دائن': 'cr', '贷': 'cr', 'जमा': 'cr', a: 'cr',
  dr: 'dr', d: 'dr', debit: 'dr', s: 'dr', db: 'dr', 'مدين': 'dr', '借': 'dr', b: 'dr', 'नामे': 'dr',
}
const markerOf = (s: string) => MARKERS[s.toLowerCase().replace(/[().]/g, '')] ?? null
const CUR_AFFIX = /^(?:AED|USD|EUR|GBP|SAR|QAR|KWD|BHD|OMR|INR|PKR|EGP|TRY|TL|RUB|CNY|RMB|DHS?|RS\.?|US\$|R\$|[$€£₹₺₽¥৳₱₦]|درهم|ريال|د\.إ|ر\.س)\.?/i
const CUR_SUFFIX = /(?:AED|USD|EUR|GBP|SAR|QAR|KWD|BHD|OMR|INR|PKR|EGP|TRY|TL|RUB|CNY|DHS?|[$€£₹₺₽¥]|درهم|ريال)$/i

/**
 * One printed amount, in any country's style: 1,234.56 · 1.234,56 · 1 234,56 · 1'234.56 · 1,23,456.78 · (500.00) ·
 * 500.00- · -500.00 · 500.00CR. A single separator followed by exactly three digits separates thousands, unless the
 * currency has three decimals.
 */
export function parseMoney(raw: string, threeDecimals = false, ocr = false): Money | null {
  let s = normalizeDigits(raw).replace(/[\s\u00A0\u202F\u200e\u200f\u202a-\u202e]+/g, '').replace(/[’‘`´]/g, "'").replace(/[–—]/g, '-')
  if (!/\d/.test(s) || s.length > 34) return null
  let marker: 'cr' | 'dr' | null = null
  let neg = false
  let signed = false
  const brackets = /^[([](.+)[)\]]([a-z]{0,2})$/i.exec(s)
  if (brackets) {
    neg = true
    s = brackets[1]! + brackets[2]!
  }
  for (let i = 0; i < 4; i++) {
    const before = s
    s = s.replace(CUR_AFFIX, '')
    if (/^[-+]/.test(s)) {
      if (s[0] === '-') neg = true
      signed = true
      s = s.slice(1)
    }
    const m = /^(.*\d)(cr|dr|c|d|دائن|مدين)\.?$/i.exec(s)
    if (m) {
      marker = markerOf(m[2]!)
      s = m[1]!
    }
    if (/\d[-+]$/.test(s)) {
      if (s.endsWith('-')) neg = true
      signed = true
      s = s.slice(0, -1)
    }
    s = s.replace(CUR_SUFFIX, '')
    if (s === before) break
  }
  // Letters an optical reader takes for digits, only inside something that is otherwise a number.
  if (ocr && /[OoQlI|SB]/.test(s) && (s.match(/\d/g) ?? []).length >= s.replace(/[.,]/g, '').length * 0.6) {
    s = s.replace(/[OoQ]/g, '0').replace(/[lI|]/g, '1').replace(/S/g, '5').replace(/B/g, '8')
  }
  if (!/^\d[\d.,']*$|^[.,]\d{1,3}$/.test(s) || /[.,']$/.test(s)) return null
  s = s.replace(/'/g, '')
  const dot = s.lastIndexOf('.')
  const comma = s.lastIndexOf(',')
  let dec = -1
  if (dot >= 0 && comma >= 0) {
    dec = Math.max(dot, comma)
    if (s.indexOf(s[dec]!) !== dec) return null // 1,234.567.89
  } else if (dot >= 0 || comma >= 0) {
    const at = Math.max(dot, comma)
    const many = s.indexOf(s[at]!) !== at
    const after = s.length - at - 1
    if (!many && (after !== 3 || threeDecimals || s.startsWith('0') || at === 0)) dec = at
  }
  const whole = (dec >= 0 ? s.slice(0, dec) : s).replace(/[.,]/g, '')
  const frac = dec >= 0 ? s.slice(dec + 1) : ''
  // Grouping must look like grouping (12.05 is not thousands; dates and codes like 12.34.56 are not money).
  if (dec < 0 || /[.,]/.test(s.slice(0, dec))) {
    const groups = (dec >= 0 ? s.slice(0, dec) : s).split(/[.,]/)
    if (groups.length > 1 && (groups[groups.length - 1]!.length !== 3 || groups.slice(1, -1).some((g) => g.length !== 3 && g.length !== 2) || groups[0]!.length > 3)) return null
  }
  if (whole.length > 13 || frac.length > 4) return null
  const value = Number(`${whole || '0'}.${frac || '0'}`)
  if (!Number.isFinite(value)) return null
  return { value: neg ? -value : value, decimals: frac.length, marker, signed: signed || neg || marker != null }
}

// ---------------------------------------------------------------- rows

interface Cell {
  x0: number
  x1: number
  text: string
  kind: 'text' | 'money' | 'date'
  money?: Money
  iso?: string
  /** Month and day of a date printed without its year. */
  md?: string
  cell?: boolean
}
interface Row {
  page: number
  ocr: boolean
  y0: number
  y1: number
  words: Word[]
  cells: Cell[]
}

const heightOf = (words: Word[]) => {
  const hs = words.map((w) => w.y1 - w.y0).filter((h) => h > 0).sort((a, b) => a - b)
  return hs[Math.floor(hs.length / 2)] || 10
}

function rowsOf(page: DocPage): Row[] {
  const words = page.words.filter((w) => w.text.trim())
  if (!words.length) return []
  const h = heightOf(words)
  const sorted = [...words].sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1))
  const rows: Array<{ c: number; n: number; words: Word[] }> = []
  for (const w of sorted) {
    const c = (w.y0 + w.y1) / 2
    // Only the last few rows can match: rows come in order.
    let best: (typeof rows)[number] | null = null
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
      const d = Math.abs(rows[i]!.c - c)
      if (d <= h * 0.55 && (!best || d < Math.abs(best.c - c))) best = rows[i]!
    }
    if (best) {
      best.words.push(w)
      best.c = (best.c * best.n + c) / (best.n + 1)
      best.n += 1
    } else rows.push({ c, n: 1, words: [w] })
  }
  return rows
    .sort((a, b) => a.c - b.c)
    .map((r) => {
      const ws = r.words.sort((a, b) => a.x0 - b.x0)
      return { page: page.n, ocr: !!page.ocr, y0: Math.min(...ws.map((w) => w.y0)), y1: Math.max(...ws.map((w) => w.y1)), words: ws, cells: [] }
    })
}

/** Words in the order they are read: right to left when the line is mainly Arabic script, with numbers and Latin runs kept. */
export function joinWords(words: Array<{ text: string; x0: number; x1: number }>): string {
  const ws = [...words].sort((a, b) => a.x0 - b.x0)
  const rtl = ws.filter((w) => RTL.test(w.text)).length
  const latin = ws.filter((w) => /[A-Za-z\u00C0-\u024F\u0400-\u04FF]/.test(w.text)).length
  if (!rtl || rtl < latin) return ws.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim()
  const out: string[] = []
  for (let i = ws.length - 1; i >= 0; ) {
    if (RTL.test(ws[i]!.text)) {
      out.push(ws[i]!.text)
      i--
      continue
    }
    let j = i
    while (j > 0 && !RTL.test(ws[j - 1]!.text)) j--
    out.push(...ws.slice(j, i + 1).map((w) => w.text))
    i = j - 1
  }
  return out.join(' ').replace(/\s+/g, ' ').trim()
}

const MD_RE = new RegExp(`^(\\d{1,2})[\\s\\-/.]*(${MONTH_ALT})\\.?$|^(${MONTH_ALT})\\.?[\\s\\-/.]*(\\d{1,2})$`, 'iu')
const MD_NUM = /^(\d{1,2})[-/.](\d{1,2})$/

/** Splits a row into dates, amounts and text. */
function cellsOf(row: Row, opt: { three: boolean; spaceThousands: boolean; h: number; monthFirst: boolean }): Cell[] {
  const out: Cell[] = []
  const ws = row.words
  const text = ws.map((w) => normalizeDigits(w.text))
  const used = new Array<boolean>(ws.length).fill(false)
  const gap = (i: number) => ws[i + 1]!.x0 - ws[i]!.x1

  // Dates: up to five words ("5 de enero de 2026"), the longest that reads as a date.
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    const w = ws[i]!
    if (w.iso) {
      out.push({ x0: w.x0, x1: w.x1, text: w.text, kind: 'date', iso: w.iso, cell: w.cell })
      used[i] = true
      continue
    }
    for (let n = Math.min(w.cell ? 1 : 5, ws.length - i); n > 0; n--) {
      if (n > 1 && ws.slice(i, i + n).some((x, k) => x.cell || used[i + k] || (k > 0 && gap(i + k - 1) > opt.h * 1.6))) continue
      const joined = text.slice(i, i + n).join(' ').trim()
      if (!/\d/.test(joined) || joined.length > 40) continue
      const span = { x0: w.x0, x1: ws[i + n - 1]!.x1, text: joined, cell: w.cell }
      const full = findDate(joined, opt.monthFirst)
      // Only a date (a time may follow): "INV 01/02/2026" stays text and is found word by word.
      if (full && joined.replace(full.match, '').replace(/\d{1,2}:\d{2}(:\d{2})?(\s*[ap]m)?|T|Z|[.,;:()]/gi, '').trim() === '') {
        out.push({ ...span, kind: 'date', iso: full.iso })
      } else {
        const m = MD_RE.exec(joined)
        const num = !m && n === 1 ? MD_NUM.exec(joined) : null
        if (m) {
          const mon = monthOf((m[2] ?? m[3])!)
          const day = Number(m[1] ?? m[4])
          if (!mon || day < 1 || day > 31) continue
          out.push({ ...span, kind: 'date', md: `${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}` })
        } else if (num) {
          let [d, mo] = [Number(num[1]), Number(num[2])]
          if (opt.monthFirst || (mo > 12 && d <= 12)) [d, mo] = [mo, d]
          if (mo < 1 || mo > 12 || d < 1 || d > 31 || i > 1) continue
          out.push({ ...span, kind: 'date', md: `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` })
        } else continue
      }
      for (let k = 0; k < n; k++) used[i + k] = true
      break
    }
  }

  // Amounts, with a sign, bracket, currency or CR / DR printed as its own word, and digits split by an optical reader.
  for (let i = 0; i < ws.length; i++) {
    if (used[i]) continue
    const w = ws[i]!
    if (w.num != null && w.cell) {
      out.push({ x0: w.x0, x1: w.x1, text: w.text, kind: 'money', cell: true, money: { value: r2(w.num), decimals: 2, marker: null, signed: w.num < 0 } })
      used[i] = true
      continue
    }
    let hit: { n: number; money: Money } | null = null
    if (w.cell) {
      const m = parseMoney(w.text, opt.three, row.ocr)
      if (m) hit = { n: 1, money: m }
    } else if (/^[-+(]?[\d.,'’]|^[-+(]$/.test(text[i]!) || CUR_AFFIX.test(text[i]!) || row.ocr) {
      for (let n = Math.min(4, ws.length - i); n > 0; n--) {
        const part = ws.slice(i, i + n)
        if (part.some((x, k) => x.cell || used[i + k])) continue
        if (n > 1) {
          // Joined only when nearly touching, or a thousands group printed with a space, or a sign / marker / currency.
          const ok = part.every((_, k) => {
            if (k === 0) return true
            const g = gap(i + k - 1)
            const a = text[i + k - 1]!
            const b = text[i + k]!
            if (g < opt.h * 0.22) return true
            if (g < opt.h * 0.9 && opt.spaceThousands && /^[-+(]?\d{1,3}$/.test(a) && /^\d{3}([.,]\d{1,3})?[-+)]?$/.test(b)) return true
            return g < opt.h * 1.5 && (/^[-+(]$/.test(a) || /^[)\-+]$/.test(b) || (markerOf(b) != null && b.length > 1) || (new RegExp(`${CUR_AFFIX.source}$`, 'i').test(a) && /\d/.test(b)))
          })
          if (!ok) continue
        }
        const m = parseMoney(part.map((x) => x.text).join(''), opt.three, row.ocr)
        if (m) {
          hit = { n, money: m }
          break
        }
      }
    }
    if (hit) {
      out.push({ x0: w.x0, x1: ws[i + hit.n - 1]!.x1, text: ws.slice(i, i + hit.n).map((x) => x.text).join(' '), kind: 'money', money: hit.money, cell: w.cell })
      for (let k = 0; k < hit.n; k++) used[i + k] = true
    } else {
      out.push({ x0: w.x0, x1: w.x1, text: w.text, kind: 'text', cell: w.cell })
      used[i] = true
    }
  }
  return out.sort((a, b) => a.x0 - b.x0)
}

// ---------------------------------------------------------------- columns

interface Column {
  x0: number
  x1: number
  n: number
}

/** Groups spans into columns by the edge they line up on (banks align amounts right, some left or centred). */
function columnsOf(spans: Array<{ x0: number; x1: number }>, tol: number): Column[] {
  if (!spans.length) return []
  const edges: Array<(s: { x0: number; x1: number }) => number> = [(s) => s.x1, (s) => s.x0, (s) => (s.x0 + s.x1) / 2]
  let best: Column[] = []
  for (const edge of edges) {
    const sorted = [...spans].sort((a, b) => edge(a) - edge(b))
    const cols: Column[] = []
    let last = -Infinity
    for (const s of sorted) {
      const e = edge(s)
      const c = cols[cols.length - 1]
      if (c && e - last <= tol) {
        c.x0 = Math.min(c.x0, s.x0)
        c.x1 = Math.max(c.x1, s.x1)
        c.n += 1
      } else cols.push({ x0: s.x0, x1: s.x1, n: 1 })
      last = e
    }
    // Columns that overlap are the same column with ragged edges.
    cols.sort((a, b) => a.x0 - b.x0)
    const merged: Column[] = []
    for (const c of cols) {
      const p = merged[merged.length - 1]
      if (p && Math.min(p.x1, c.x1) - Math.max(p.x0, c.x0) > 0.35 * Math.min(p.x1 - p.x0, c.x1 - c.x0)) {
        p.x0 = Math.min(p.x0, c.x0)
        p.x1 = Math.max(p.x1, c.x1)
        p.n += c.n
      } else merged.push({ ...c })
    }
    if (!best.length || merged.length < best.length) best = merged
    // Right-aligned amounts are the rule: keep that edge unless it scatters.
    if (edge === edges[0] && merged.length <= 4) break
  }
  return best
}

const columnAt = (cols: Column[], s: { x0: number; x1: number }): number => {
  let hit = -1
  let over = 0
  cols.forEach((c, i) => {
    const o = Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0)
    if (o > over) {
      over = o
      hit = i
    }
  })
  return hit
}

// ---------------------------------------------------------------- naming the columns

type Model = { kind: 'pair'; d: number; c: number; b: number } | { kind: 'one'; a: number; b: number } | { kind: 'any'; b: number }

interface Entry {
  row: Row
  date: string
  dated: boolean
  money: Array<Money & { col: number }>
  marker: 'cr' | 'dr' | null
  text: string
}

interface Solved {
  entry: Entry
  /** + credit, − debit; null when the direction is not known. */
  delta: number | null
  amount: number
  /** A debit and a credit printed on one line. */
  both?: { debit: number; credit: number }
  balance: number | null
  ok: boolean
  checked: boolean
}

const at = (e: Entry, col: number) => (col < 0 ? undefined : e.money.find((m) => m.col === col))
const signedBalance = (m: Money) => (m.marker === 'dr' ? -Math.abs(m.value) : m.value)

/** Works through the lines with one naming of the columns. */
function runModel(entries: Entry[], model: Model, tol: number, opening: number | null): { solved: Solved[]; verified: number; checkable: number } {
  const near = (a: number, b: number) => Math.abs(a - b) < tol
  let dSign = 1
  let cSign = 1
  if (model.kind === 'pair') {
    const side = (col: number) => {
      const v = entries.map((e) => at(e, col)?.value ?? 0).filter((x) => x !== 0)
      return v.filter((x) => x < 0).length > v.length / 2 ? -1 : 1
    }
    dSign = side(model.d)
    cSign = side(model.c)
  }
  const solved: Solved[] = []
  let prev = opening
  let verified = 0
  let checkable = 0
  let group: Solved[] = []

  for (const e of entries) {
    const balTok = at(e, model.b)
    const balance = balTok ? signedBalance(balTok) : null
    let delta: number | null = null
    let amount = 0
    let both: Solved['both']
    if (model.kind === 'pair') {
      const d = (at(e, model.d)?.value ?? 0) * dSign
      const c = (at(e, model.c)?.value ?? 0) * cSign
      delta = r2(c - d)
      amount = Math.abs(delta)
      if (d > 0 && c > 0) both = { debit: d, credit: c }
    } else {
      const cand = model.kind === 'one' ? [at(e, model.a)] : e.money.filter((m) => m.col !== model.b && m.value !== 0)
      const toks = cand.filter((m): m is Money & { col: number } => !!m && m.value !== 0)
      const t = toks[toks.length - 1]
      amount = Math.abs(t?.value ?? 0)
      const mark = t?.marker ?? e.marker
      delta = !t ? 0 : mark ? (mark === 'cr' ? amount : -amount) : t.value < 0 ? -amount : t.signed ? amount : null
      if (balance != null && prev != null && !group.length) {
        const diff = r2(balance - prev)
        const hit = toks.find((m) => near(Math.abs(m.value), Math.abs(diff)))
        if (hit && Math.abs(diff) >= tol) {
          delta = diff
          amount = Math.abs(diff)
        }
      }
    }
    // A dated line with only a balance is an opening / closing / carried-forward line, not a transaction.
    const s: Solved = { entry: e, delta, amount, both, balance, ok: false, checked: false }
    solved.push(s)
    group.push(s)
    if (balance == null) continue
    if (prev != null) {
      const diff = r2(balance - prev)
      const movers = group.filter((g) => g.amount > 0)
      const known = movers.every((g) => g.delta != null)
      let ok = known && near(movers.reduce((t, g) => t + g.delta!, 0), diff)
      if (!ok && movers.some((g) => !g.entry.dated)) {
        // Undated amounts that are not transactions (a total, a rate printed under the line).
        const dated = movers.filter((g) => g.entry.dated)
        if (dated.length && dated.every((g) => g.delta != null) && near(dated.reduce((t, g) => t + g.delta!, 0), diff)) {
          for (const g of movers) if (!g.entry.dated) g.amount = -1
          ok = true
        }
      }
      if (!ok && !known && movers.length <= 10) {
        // One amount column and one balance for several lines: the only way of adding and taking away that fits.
        const free = movers.filter((g) => g.delta == null)
        const fixed = movers.reduce((t, g) => t + (g.delta ?? 0), 0)
        const fits: number[] = []
        for (let bits = 0; bits < 1 << free.length && fits.length < 2; bits++) {
          const sum = free.reduce((t, g, i) => t + (bits & (1 << i) ? g.amount : -g.amount), fixed)
          if (near(sum, diff)) fits.push(bits)
        }
        if (fits.length === 1) {
          free.forEach((g, i) => (g.delta = fits[0]! & (1 << i) ? g.amount : -g.amount))
          ok = true
        }
      }
      const n = movers.filter((g) => g.amount > 0).length
      checkable += n
      if (ok) verified += n
      for (const g of group) {
        g.checked = true
        g.ok = ok
      }
    }
    prev = balance
    group = []
  }
  return { solved, verified, checkable }
}

const OPENING = /\b(opening balance|balance (brought|b\/)?\s*f(orwar)?d|brought forward|b\/f|previous balance|balance at (the )?(start|beginning)|anfangssaldo|alter kontostand)|الرصيد الافتتاحي|رصيد سابق|الرصيد السابق|رصيد افتتاحي|solde (initial|pr[ée]c[ée]dent)|ancien solde|saldo (inicial|anterior|iniziale|precedente)|devreden|a[çc][ıi]l[ıi][şs] bakiye|входящий остаток|प्रारंभिक शेष|موجودی اولیه|مانده اولیه|ابتدائی بیلنس|প্রারম্ভিক|தொடக்க இருப்பு|期初余额|上期余额/iu
const NOT_A_LINE = /\b(closing balance|balance c\/f|carried forward|total (credits|debits|withdrawals|deposits)|page \d+ of|grand total|sub ?total|totals?)\b|الرصيد الختامي|المجموع|الإجمالي|الاجمالي|الرصيد المرحل|\btotaux?\b|\btotales?\b|\bsumme\b|\btoplam\b|итого|कुल|合计|总计|nouveau solde|saldo final|endsaldo|neuer kontostand|kapan[ıi][şs]/iu
const CREDIT_WORDS = /\b(credit|deposit|salary|sal|payroll|inward|received|refund|transfer from|tt in|ipp in|versement|cr[ée]dit|gutschrift|gehalt|abono|n[óo]mina|ingreso|maa[şs]|gelen|bonifico ricevuto|stipendio)\b|إيداع|ايداع|راتب|حوالة واردة|تحويل وارد|зарплата|зачисление|поступление|वेतन|जमा|工资|存入|汇入/iu
const DEBIT_WORDS = /\b(debit|withdraw\w*|purchase|pos|atm|payment|charges?|fee|transfer to|outward|emi|instal?ment|retrait|d[ée]bit|pr[ée]l[èe]vement|achat|lastschrift|kartenzahlung|miete|cargo|compra|retiro|[öo]deme|giden|prelievo|addebito|pagamento)\b|سحب|شراء|رسوم|دفع|سداد|قسط|حوالة صادرة|покупка|оплата|списание|снятие|निकासी|भुगतान|消费|支取|汇出|手续费/iu

function monthFirstOf(rows: Row[]): boolean {
  let first = 0
  let second = 0
  for (const r of rows) {
    for (const w of r.words) {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](?:20)?\d{2}\b/.exec(normalizeDigits(w.text))
      if (!m) continue
      if (+m[1]! > 12 && +m[2]! <= 12) first++
      if (+m[2]! > 12 && +m[1]! <= 12) second++
    }
  }
  return second > first
}

/** The year of a date printed as day and month only. */
function yearFor(md: string, period: StatementPeriod | null, anchor: string, today: string): string {
  if (period) {
    const lo = +period.from.slice(0, 4)
    const hi = +period.to.slice(0, 4)
    for (let y = hi; y >= lo; y--) {
      const iso = `${y}-${md}`
      if (iso >= shift(period.from, -10) && iso <= shift(period.to, 10)) return iso
    }
  }
  const end = period?.to || anchor || today
  const y = +end.slice(0, 4)
  return `${y}-${md}` <= shift(end, 10) ? `${y}-${md}` : `${y - 1}-${md}`
}
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const realDate = (iso: string) => !Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) && new Date(`${iso}T00:00:00Z`).toISOString().startsWith(iso)

interface Layout {
  result: Omit<LayoutResult, 'currency' | 'language' | 'period'>
}

function solveLayout(rows: Row[], ctx: { three: boolean; period: StatementPeriod | null; today: string; tol: number }): Layout {
  const none: Layout = { result: { lines: [], openingBalance: null, verified: 0, checkable: 0, basis: 'none', unread: [] } }
  if (!rows.length) return none
  const width = rows.reduce((m, r) => r.words.reduce((k, w) => Math.max(k, w.x1), m), 0)
  const h = heightOf(rows.flatMap((r) => r.words))
  const grid = rows.some((r) => r.words.some((w) => w.cell))
  const edge = grid ? 1 : Math.max(h * 0.7, width * 0.009)

  // ---- Date columns
  const dateCells = rows.flatMap((r) => r.cells.filter((c) => c.kind === 'date'))
  if (!dateCells.length) return none
  const dateCols = columnsOf(dateCells, edge)
  const lead = dateCols.map((c, i) => ({ i, n: rows.filter((r) => r.cells.some((x) => x.kind === 'date' && columnAt(dateCols, x) === i)).length, c }))
  const most = Math.max(...lead.map((l) => l.n))
  const good = lead.filter((l) => l.n >= Math.max(1, most * 0.45))
  const headAt = headingsOf(rows, good.map((g) => g.c))
  const rtlDoc = rows.filter((r) => r.words.some((w) => RTL.test(w.text))).length > rows.length * 0.5
  const inversions = (i: number) => {
    const ds = rows.flatMap((r) => r.cells.filter((x) => x.kind === 'date' && columnAt(dateCols, x) === i).map((x) => dateOf(x, ctx)))
    let up = 0
    let down = 0
    for (let k = 1; k < ds.length; k++) {
      if (ds[k]! < ds[k - 1]!) down++
      else if (ds[k]! > ds[k - 1]!) up++
    }
    return Math.min(up, down)
  }
  good.sort((a, b) => {
    const va = headAt.get(good.indexOf(a)) === 'valueDate' ? 1 : 0
    const vb = headAt.get(good.indexOf(b)) === 'valueDate' ? 1 : 0
    return va - vb || inversions(a.i) - inversions(b.i) || b.n - a.n || (rtlDoc && !grid ? b.c.x0 - a.c.x0 : a.c.x0 - b.c.x0)
  })
  const dateIdx = new Set(good.map((g) => g.i))
  const mainDate = good[0]!.i

  // ---- Lines with a date, and lines under them that may be more transactions of the same day
  const isDated = (r: Row) => r.cells.find((c) => c.kind === 'date' && columnAt(dateCols, c) === mainDate) ?? r.cells.find((c) => c.kind === 'date' && dateIdx.has(columnAt(dateCols, c)))
  const datedRows = rows.filter((r) => isDated(r) && r.cells.some((c) => c.kind === 'money'))
  if (!datedRows.length) return none
  const lastMoney = datedRows.map((r) => r.cells.filter((c) => c.kind === 'money')).map((m) => m[m.length - 1]!)
  const useDecimals = lastMoney.filter((m) => m.money!.decimals > 0).length > lastMoney.length * 0.6
  const isAmount = (c: Cell) => c.kind === 'money' && (c.cell || !useDecimals || c.money!.decimals > 0)
  const firstDated = rows.indexOf(datedRows[0]!)
  const lastDated = rows.indexOf(datedRows[datedRows.length - 1]!)
  // The rows between them count too: a balance printed once a day sits on a line without a date.
  const body = rows.filter((r, i) => i >= firstDated && (i <= lastDated || (i <= lastDated + 12 && r.page === rows[lastDated]!.page)) && (isDated(r) || !NOT_A_LINE.test(joinWords(r.words))))
  const moneyCols = columnsOf(body.flatMap((r) => r.cells.filter(isAmount)), edge)
  const headRoles = headingsOf(rows, moneyCols)
  // A scan that lost the decimal point: a whole number under a column of amounts with fils is that amount.
  if (useDecimals) {
    for (const r of body) {
      if (!r.ocr) continue
      for (const c of r.cells) {
        if (c.kind !== 'money' || c.money!.decimals > 0 || !/^\D*\d{3,12}\D*$/.test(normalizeDigits(c.text))) continue
        const col = moneyCols[columnAt(moneyCols, c)]
        if (col && col.n >= 3 && Math.abs(col.x1 - c.x1) < h * 1.2) c.money = { ...c.money!, value: c.money!.value / 100, decimals: 2 }
      }
    }
  }

  // ---- The columns worth trying: those with most amounts, and any with a money heading
  const MONEY: ColumnRole[] = ['debit', 'credit', 'amount', 'balance']
  const ranked = moneyCols
    .map((c, i) => ({ i, n: c.n + (MONEY.includes(headRoles.get(i)!) ? 1e6 : 0) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 7)
    .map((c) => c.i)
  const byRole = (role: ColumnRole) => [...headRoles].find(([, r]) => r === role)?.[0] ?? -1
  const headed: Model | null =
    byRole('debit') >= 0 || byRole('credit') >= 0
      ? { kind: 'pair', d: byRole('debit'), c: byRole('credit'), b: byRole('balance') }
      : byRole('amount') >= 0
        ? { kind: 'one', a: byRole('amount'), b: byRole('balance') }
        : null

  const entries: Entry[] = []
  let day = ''
  let anchorDate = ''
  for (const r of rows) for (const c of r.cells) if (c.kind === 'date' && c.iso && c.iso > anchorDate && c.iso <= shift(ctx.today, 31)) anchorDate = c.iso
  rows.forEach((r, idx) => {
    const d = isDated(r)
    const money = r.cells.filter(isAmount).map((c) => ({ ...c.money!, col: columnAt(moneyCols, c) })).filter((m) => ranked.includes(m.col))
    const text = r.cells.filter((c) => c.kind === 'text').map((c) => c.text).join(' ')
    if (d) {
      const iso = d.iso ?? yearFor(d.md!, ctx.period, anchorDate, ctx.today)
      if (realDate(iso)) day = iso
    }
    if (!money.length || !day || idx < firstDated) return
    // Lines after the last dated one belong to it only when close below.
    if (!d && idx > lastDated && (r.page !== rows[lastDated]!.page || NOT_A_LINE.test(text))) return
    if (!d && NOT_A_LINE.test(text)) return
    if (OPENING.test(joinWords(r.words)) && money.length === 1) {
      entries.push({ row: r, date: day, dated: !!d, money: [{ ...money[0]!, col: -2 }], marker: null, text })
      return
    }
    // CR / DR in a column of its own.
    const mk = r.cells.filter((c) => c.kind === 'text').map((c) => (/^\(?(cr|dr|c|d|db|h|s|دائن|مدين|借|贷)\.?\)?$/i.test(c.text.trim()) ? markerOf(c.text.trim()) : null)).filter(Boolean)
    entries.push({ row: r, date: day, dated: !!d, money, marker: mk.length === 1 ? mk[0]! : null, text })
  })
  if (!entries.length) return none

  // ---- Opening balance printed above the table or on its first line
  const openings: number[] = []
  rows.forEach((r) => {
    if (!OPENING.test(joinWords(r.words))) return
    const m = r.cells.filter((c) => c.kind === 'money')
    if (m.length) for (const x of [m[m.length - 1]!, m[0]!]) openings.push(signedBalance(x.money!))
  })
  const lines = entries.filter((e) => e.money[0]!.col !== -2 && !(NOT_A_LINE.test(e.text) && e.money.length < 2))
  if (!lines.length) return none

  const ascending = lines[0]!.date <= lines[lines.length - 1]!.date
  const models: Model[] = []
  if (headed) models.push(headed)
  for (const b of ranked) {
    models.push({ kind: 'any', b })
    for (const a of ranked) {
      if (a === b) continue
      models.push({ kind: 'one', a, b })
      for (const c of ranked) if (c !== a && c !== b) models.push({ kind: 'pair', d: a, c, b })
    }
  }
  // Newest-first statements are worked through from the bottom.
  const orders = ascending && lines[0]!.date !== lines[lines.length - 1]!.date ? [lines, reversed(lines)] : [reversed(lines), lines]
  if (lines[0]!.date === lines[lines.length - 1]!.date) orders.reverse()
  let best: { model: Model; order: Entry[]; run: ReturnType<typeof runModel>; score: number } | null = null
  // On a long statement the names are settled on a sample, then the whole statement is worked through.
  const sample = (o: Entry[]) => (o.length > 600 ? o.slice(0, 600) : o)
  models.forEach((model) => {
    orders.forEach((order, k) => {
      const run = runModel(sample(order), model, ctx.tol, null)
      const isHead = model === headed
      const score = run.verified + (isHead ? 0.6 : 0) + (k === 0 ? 0.2 : 0) + (model.kind === 'pair' ? 0.3 : model.kind === 'one' ? 0.1 : 0)
      if (!best || score > best.score) best = { model, order, run, score }
    })
  })
  let { model, order, run } = best!
  let basis: LayoutResult['basis'] = model === headed ? 'headings' : 'arithmetic'
  if (run.verified === 0) {
    order = orders[0]!
    if (headed) {
      model = headed
      basis = 'headings'
    } else {
      // No headings and nothing adds up: the last column is the balance when lines carry two amounts.
      const two = lines.filter((l) => l.money.length >= 2).length > lines.length / 2
      model = { kind: 'any', b: two ? Math.max(...ranked) : -1 }
      basis = 'words'
    }
  }
  // The opening balance that makes the first line add up; else the one printed.
  let opening: number | null = null
  for (const o of openings) {
    const first = runModel(order.slice(0, 40), model, ctx.tol, o)
    const k = first.solved.findIndex((s) => s.balance != null)
    if (k >= 0 && first.solved[k]!.ok) {
      opening = o
      break
    }
  }
  if (opening == null && openings.length && !order.some((e) => at(e, model.b))) opening = openings[0]!
  run = runModel(order, model, ctx.tol, opening)

  // ---- A line the names do not fit, when the balance around it does say which way it went
  const solved = run.solved.filter((s) => s.amount >= 0)
  const digits = (n: number) => String(Math.round(Math.abs(n) * 100))
  const lookalike = (a: number, b: number) => {
    const [x, y] = [digits(a), digits(b)]
    if (Math.abs(x.length - y.length) > 1) return false
    if (x.length === y.length) return [...x].filter((ch, i) => ch !== y[i]).length <= 3
    const [short, long] = x.length < y.length ? [x, y] : [y, x]
    return [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short)
  }
  const out: LayoutLine[] = []
  const notes = new Map<Solved, string>()
  let prevBal: number | null = opening
  for (let i = 0; i < solved.length; i++) {
    const s = solved[i]!
    if (s.checked && !s.ok && s.balance != null && prevBal != null) {
      const diff = r2(s.balance - prevBal)
      if (s.amount > 0 && Math.abs(Math.abs(diff) - s.amount) < ctx.tol) {
        s.delta = diff
        s.both = undefined
        s.ok = true
        run.verified += 1
      } else if (s.entry.row.ocr) {
        const next = solved[i + 1]
        const nextFits = (bal: number) => next && next.balance != null && next.amount > 0 && Math.abs(Math.abs(next.balance - bal) - next.amount) < ctx.tol
        // The balance was misread: the next line starts from the right one.
        const fixed = s.delta != null ? [r2(prevBal + s.delta)] : [r2(prevBal + s.amount), r2(prevBal - s.amount)]
        // One that both this line and the next one agree on to the fils.
        const bal = s.amount > 0 ? fixed.find((b) => nextFits(b)) : undefined
        if (bal != null) {
          notes.set(s, `Balance read as ${s.balance.toFixed(2)}, corrected to ${bal.toFixed(2)} from the lines around it`)
          s.balance = bal
          s.delta = r2(bal - prevBal)
          s.ok = true
          run.verified += 1
          if (next) {
            next.delta = r2(next.balance! - bal)
            if (!next.ok) run.verified += 1
            next.ok = true
          }
        } else if (diff !== 0 && s.amount > 0 && lookalike(diff, s.amount) && (nextFits(s.balance) || i === solved.length - 1)) {
          notes.set(s, `Amount read as ${s.amount.toFixed(2)}, corrected to ${Math.abs(diff).toFixed(2)} from the running balance`)
          s.delta = diff
          s.amount = Math.abs(diff)
          s.both = undefined
          s.ok = true
          run.verified += 1
        }
      }
    }
    if (s.balance != null) prevBal = s.balance
    else if (prevBal != null && s.delta != null) prevBal = r2(prevBal + s.delta)
  }

  // ---- The first line, when nothing before it says which way it went: the opening balance is printed somewhere
  const allMoney = new Set(rows.flatMap((r) => r.cells.filter((c) => c.kind === 'money').map((c) => r2(c.money!.value))))
  const moneyUsed = new Set<Cell>()
  const anchors = new Map<Row, { line: LayoutLine; s: Solved }>()
  for (const s of solved) {
    if (s.amount === 0) continue
    let uncertain = false
    let delta = s.delta
    if (delta == null && s.balance != null) {
      const [up, down] = [allMoney.has(r2(s.balance - s.amount)), allMoney.has(r2(s.balance + s.amount))]
      if (up !== down) delta = up ? s.amount : -s.amount
    }
    if (delta == null) {
      const words = joinWords(s.entry.row.words)
      const [c, d] = [CREDIT_WORDS.test(words), DEBIT_WORDS.test(words)]
      if (c !== d) delta = c ? s.amount : -s.amount
      else {
        delta = -s.amount
        uncertain = true
      }
    }
    const e = s.entry
    const line: LayoutLine = {
      date: e.date,
      description: '',
      debit: s.both ? s.both.debit : delta < 0 ? r2(-delta) : 0,
      credit: s.both ? s.both.credit : delta > 0 ? r2(delta) : 0,
      balance: s.balance,
      printed: joinWords(e.row.words),
      page: e.row.page,
      uncertain,
      ...(notes.has(s) ? { corrected: notes.get(s)! } : {}),
    }
    out.push(line)
    anchors.set(e.row, { line, s })
    const used = new Set(model.kind === 'pair' ? [model.d, model.c, model.b] : model.kind === 'one' ? [model.a, model.b] : ranked)
    for (const c of e.row.cells) if (isAmount(c) && used.has(columnAt(moneyCols, c))) moneyUsed.add(c)
  }

  // ---- Descriptions: the line's own words, and the wrapped lines that belong to it
  const extra = wrapped(rows, anchors, h, grid)
  for (const [row, { line }] of anchors) {
    const isMark = (c: Cell) => c.kind === 'text' && /^\(?(cr|dr|دائن|مدين|借|贷)\.?\)?$/i.test(c.text.trim())
    const own = (r: Row, first: boolean) =>
      joinWords(r.cells.filter((c) => !(first && ((c.kind === 'date' && dateIdx.has(columnAt(dateCols, c))) || moneyUsed.has(c) || isMark(c)))).map((c) => ({ text: c.text, x0: c.x0, x1: c.x1 })))
    const { above, below } = extra.get(row) ?? { above: [], below: [] }
    line.description = [...above.map((r) => own(r, false)), own(row, true), ...below.map((r) => own(r, false))].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
    if (above.length || below.length) line.printed = [...above, row, ...below].map((r) => joinWords(r.words)).join('\n')
  }

  // ---- Dated rows with an amount that ended up on no line
  const kept = new Set([...anchors.keys()])
  const known = new Set(solved.map((s) => s.entry.row))
  const unread = datedRows.filter((r) => !kept.has(r) && !known.has(r) && !OPENING.test(joinWords(r.words)) && !NOT_A_LINE.test(joinWords(r.words))).map((r) => joinWords(r.words))
  const checked = run.solved.filter((s) => s.amount > 0)
  return {
    result: {
      lines: out,
      openingBalance: opening,
      verified: Math.min(run.verified, checked.length),
      checkable: run.checkable,
      basis,
      unread,
    },
  }
}

const reversed = <T>(a: T[]) => [...a].reverse()
const dateOf = (c: Cell, ctx: { period: StatementPeriod | null; today: string }) => c.iso ?? yearFor(c.md!, ctx.period, '', ctx.today)

/** The role each column's heading gives it. Headings may be stacked on two rows, or printed in two languages. */
function headingsOf(rows: Row[], cols: Column[]): Map<number, ColumnRole> {
  const votes = new Map<number, Map<ColumnRole, number>>()
  for (let i = 0; i < rows.length; i++) {
    const found = headsOn(rows[i]!)
    // A heading row names at least two different things; one word alone ("Balance: 500") is not a heading.
    const roles = new Set(found.map((f) => f.role))
    const next = rows[i + 1] ? headsOn(rows[i + 1]!) : []
    if (roles.size < 2 && !(roles.size && next.length && new Set([...roles, ...next.map((f) => f.role)]).size >= 2)) continue
    if (rows[i]!.cells.filter((c) => c.kind === 'money').length > 1) continue
    for (const f of found) {
      let best = -1
      let bestD = Infinity
      cols.forEach((c, k) => {
        const over = Math.min(c.x1, f.x1) - Math.max(c.x0, f.x0)
        const d = over > 0 ? -over : Math.max(c.x0 - f.x1, f.x0 - c.x1)
        if (d < bestD) {
          bestD = d
          best = k
        }
      })
      if (best < 0) continue
      // Not under it: a heading of a column with no amounts must not be given to its neighbour.
      if (bestD > (rows[i]!.y1 - rows[i]!.y0) * 2.5) continue
      const v = votes.get(best) ?? new Map<ColumnRole, number>()
      v.set(f.role, (v.get(f.role) ?? 0) + (bestD < 0 ? 2 : 1))
      votes.set(best, v)
    }
  }
  const out = new Map<number, ColumnRole>()
  const pairs = [...votes].flatMap(([col, v]) => [...v].map(([role, n]) => ({ col, role, n }))).sort((a, b) => b.n - a.n)
  const taken = new Set<ColumnRole>()
  for (const p of pairs) {
    if (out.has(p.col) || taken.has(p.role)) continue
    out.set(p.col, p.role)
    taken.add(p.role)
  }
  return out
}

function headsOn(row: Row): Array<{ role: ColumnRole; x0: number; x1: number }> {
  const out: Array<{ role: ColumnRole; x0: number; x1: number }> = []
  const ws = row.words
  if (ws.length > 40) return out
  for (let i = 0; i < ws.length; ) {
    let used = 0
    for (let n = Math.min(4, ws.length - i); n > 0; n--) {
      const part = ws.slice(i, i + n)
      if (n > 1 && (part.some((w) => w.cell) || part.some((w, k) => k > 0 && w.x0 - part[k - 1]!.x1 > (row.y1 - row.y0) * 1.3))) continue
      const role = headingRole(joinWords(part)) ?? headingRole(part.map((w) => w.text).join(' '))
      if (role) {
        out.push({ role, x0: part[0]!.x0, x1: part[n - 1]!.x1 })
        used = n
        break
      }
    }
    i += used || 1
  }
  return out
}

/** Gives each text-only row between two transactions to the one it sits closest to. */
function wrapped(rows: Row[], anchors: Map<Row, unknown>, h: number, grid: boolean): Map<Row, { above: Row[]; below: Row[] }> {
  const out = new Map<Row, { above: Row[]; below: Row[] }>()
  const get = (r: Row) => out.get(r) ?? out.set(r, { above: [], below: [] }).get(r)!
  // The same words at the same height on several pages are a page heading or footer.
  const seen = new Map<string, Set<number>>()
  const words = (r: Row) => r.words.map((w) => w.text).join(' ').replace(/\d+/g, '#')
  const key = (r: Row) => `${Math.round(r.y0 / (h * 1.5))}|${words(r)}`
  for (const r of rows) seen.set(key(r), (seen.get(key(r)) ?? new Set()).add(r.page))
  // Words also printed between two transactions of one page belong to the transactions ("DUBAI ARE" on every purchase).
  const inside = new Set<string>()
  const at = rows.map((r, i) => (anchors.has(r) ? i : -1)).filter((i) => i >= 0)
  for (let a = 0; a + 1 < at.length; a++) {
    if (rows[at[a]!]!.page !== rows[at[a + 1]!]!.page) continue
    for (let i = at[a]! + 1; i < at[a + 1]!; i++) inside.add(words(rows[i]!))
  }
  const furniture = (r: Row) => !grid && seen.get(key(r))!.size > 1 && !inside.has(words(r))
  const plain = (r: Row) => !anchors.has(r) && !furniture(r) && !NOT_A_LINE.test(joinWords(r.words)) && !OPENING.test(joinWords(r.words)) && new Set(headsOn(r).map((x) => x.role)).size < 2 && !r.cells.some((c) => c.kind === 'date' && c.iso && r.cells.some((m) => m.kind === 'money'))
  const idx = at
  for (let a = 0; a < idx.length; a++) {
    const from = idx[a]!
    const to = idx[a + 1] ?? rows.length
    const between: Row[] = []
    let prev = rows[from]!
    for (let i = from + 1; i < to; i++) {
      const r = rows[i]!
      if (r.page !== rows[from]!.page) break
      // A clear space ends the wrapped text; what follows is the page's own text.
      if (!grid && r.y0 - prev.y1 > h * (a + 1 < idx.length ? 2.2 : 1.1)) break
      if (!plain(r)) break
      between.push(r)
      prev = r
    }
    if (!between.length) continue
    const next = rows[to]
    const reaches = next && next.page === rows[from]!.page && between.length === to - from - 1
    let cut = between.length
    if (reaches && !grid) {
      // Split at the widest space when one stands out (banks that centre the date on a two-line description).
      const chain = [rows[from]!, ...between, next]
      const gaps = chain.slice(1).map((r, i) => r.y0 - chain[i]!.y1)
      const widest = gaps.indexOf(Math.max(...gaps))
      const others = gaps.filter((_, i) => i !== widest)
      if (gaps[widest]! > Math.max(...others) + h * 0.25) cut = widest
    }
    get(rows[from]!).below.push(...between.slice(0, cut))
    if (next && reaches) get(next).above.push(...between.slice(cut))
  }
  return out
}

// ---------------------------------------------------------------- whole document

/** The page as lines of text, in reading order. */
export function pageLines(page: DocPage): string[] {
  return rowsOf(page).map((r) => joinWords(r.words))
}

/** Breaks a text item that holds several words into words, sharing its width by letters. */
export function splitItem(text: string, x0: number, x1: number, y0: number, y1: number): Word[] {
  const clean = text.replace(/(\d)[\u00A0\u202F](?=\d{3})/g, '$1\u2060')
  const out: Word[] = []
  const unit = (x1 - x0) / Math.max(1, clean.length)
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(clean))) out.push({ text: m[0].replace(/\u2060/g, '\u00A0'), x0: x0 + m.index * unit, x1: x0 + (m.index + m[0].length) * unit, y0, y1 })
  return RTL.test(clean) && out.length > 1 && !/[A-Za-z]/.test(clean)
    ? out.map((w) => ({ ...w, x0: x0 + x1 - w.x1, x1: x0 + x1 - w.x0 }))
    : out
}

export function readLayout(pages: DocPage[], opts: { today?: Date } = {}): LayoutResult {
  const today = (opts.today ?? new Date()).toISOString().slice(0, 10)
  const rows = pages.map(rowsOf)
  const lines = rows.map((rs) => rs.map((r) => joinWords(r.words)))
  const text = lines.flat().join('\n')
  const currency = detectCurrency(text)
  const language = detectLanguage(text)
  const three = THREE_DECIMALS.has(currency)
  const all = rows.flat()
  const monthFirst = monthFirstOf(all)
  // Thousands written with a space (1 234,56): seen as a short group followed by three digits and a decimal.
  const norm = normalizeDigits(text)
  const spaceThousands = (norm.match(/(?<![\d.,])\d{1,3} \d{3}[.,]\d{2}(?!\d)/g) ?? []).length >= 2 && !/\d,\d{3}\.\d{2}/.test(norm)
  for (const rs of rows) {
    const h = rs.length ? heightOf(rs.flatMap((r) => r.words)) : 10
    for (const r of rs) r.cells = cellsOf(r, { three, spaceThousands, h, monthFirst })
  }
  const period = parseStatementPeriod(text)
  const ctx = { three, period, today, tol: three ? 0.021 : 0.011 }

  const whole = solveLayout(all, ctx).result
  let result = whole
  // Photos and mixed files: pages differ in scale or layout. Each page is read on its own when that adds up better.
  if (pages.length > 1 && (whole.verified < whole.lines.length * 0.9 || !whole.lines.length)) {
    const parts = rows.map((rs) => solveLayout(rs, ctx).result)
    const verified = parts.reduce((s, p) => s + p.verified, 0)
    if (verified > whole.verified) {
      const filled = parts.filter((p) => p.lines.length)
      const oldestFirst = filled.length < 2 || filled[0]!.lines[0]!.date <= filled[filled.length - 1]!.lines[0]!.date
      if (!oldestFirst) filled.reverse()
      result = {
        lines: filled.flatMap((p) => p.lines),
        openingBalance: filled[0]?.openingBalance ?? null,
        verified,
        checkable: parts.reduce((s, p) => s + p.checkable, 0),
        basis: filled[0]?.basis ?? 'none',
        unread: parts.flatMap((p) => p.unread),
      }
    }
  }
  return { ...result, currency, language, period }
}
