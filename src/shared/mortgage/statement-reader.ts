/**
 * One statement, from the words on its pages (or its pasted text) to the lines the CTO check uses. The layout
 * reader places the columns; the older line-by-line reader is kept for text that has lost its layout, and whichever
 * agrees better with the bank's own running balance is used.
 */
import { accountHintOf, flagLine, parseStatementText, type ParsedStatement, type StatementTxn } from './statement-analysis'
import { parseMoney, readLayout, splitItem, type DocPage, type LayoutResult, type Word } from './statement-layout'
import { LANGUAGE_NAMES, toEnglish, type StatementLanguage } from './statement-lexicon'
import { normalizeDigits } from './statement-text'

/** Rows and columns (a spreadsheet, CSV or table) as a page: every cell a word at its column. */
export interface GridCell {
  text: string
  num?: number
  iso?: string
}
export function gridPage(rows: Array<Array<GridCell | string | null | undefined>>, n = 1): DocPage {
  const words: Word[] = []
  let width = 0
  rows.forEach((row, r) =>
    row.forEach((c, i) => {
      const cell = typeof c === 'string' ? { text: c } : c
      if (!cell?.text?.trim()) return
      width = Math.max(width, i + 1)
      words.push({ ...cell, text: cell.text.replace(/\s+/g, ' ').trim(), x0: i * 100 + 5, x1: i * 100 + 95, y0: r * 12, y1: r * 12 + 10, cell: true })
    }),
  )
  return { n, width: width * 100, height: rows.length * 12, words }
}

/** Splits delimited text (CSV, TSV, semicolon) into cells, with quotes. */
export function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

/** The separator that splits most lines into the same number of cells, or null when the text is not a table. */
export function guessSeparator(text: string): string | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 200)
  let best: { sep: string; score: number } | null = null
  for (const sep of ['\t', ';', '|', ',']) {
    const counts = new Map<number, number>()
    for (const l of lines) {
      const n = parseDelimited(l, sep)[0]?.length ?? 1
      if (n > 2) counts.set(n, (counts.get(n) ?? 0) + 1)
    }
    const top = [...counts].sort((a, b) => b[1] - a[1])[0]
    // Commas also sit inside amounts: they only count when most lines split the same way.
    if (top && top[1] >= Math.max(1, lines.length * (sep === ',' ? 0.6 : 0.4)) && (!best || top[1] > best.score * 1.2)) best = { sep, score: top[1] }
  }
  return best?.sep ?? null
}

/** Plain text as pages: by character position when the columns line up, and with the amounts counted from the right. */
function textPages(text: string): DocPage[][] {
  const lines = text.replace(/\f/g, '\n').split(/\r?\n/)
  const sep = guessSeparator(text)
  const out: DocPage[][] = []
  if (sep) out.push([gridPage(parseDelimited(text, sep))])
  const page = (words: Word[]): DocPage => ({ n: 1, width: words.reduce((m, w) => Math.max(m, w.x1), 1), height: lines.length * 12, words })
  if (/\S {2,}\S/.test(text)) out.push([page(lines.flatMap((l, i) => splitItem(l, 0, l.length * 6, i * 12, i * 12 + 10)))])
  const flat = normalizeDigits(text)
  const decimals = (flat.match(/\d[.,]\d{2}(?!\d)/g) ?? []).length >= 2
  const words: Word[] = []
  lines.forEach((l, i) => {
    const parts = l.split(/\s+/).filter(Boolean)
    const money = parts.map((p, k) => {
      const m = parseMoney(p)
      return !!m && k > 0 && (decimals ? m.decimals > 0 : k > parts.length - 4 && !/^\d{6,}$/.test(p))
    })
    const y = { y0: i * 12, y1: i * 12 + 10 }
    let x = 0
    let left = 0
    let right = money.filter(Boolean).length
    parts.forEach((p, k) => {
      if (money[k]) {
        x = 4000 - right * 200
        right -= 1
        words.push({ text: p, x0: x + 180 - p.length * 6, x1: x + 180, ...y })
        x += 184
      } else {
        // A CR / DR after an amount stays beside it; other words keep to the left.
        if (x > 0 && /^\(?(cr|dr)\.?\)?$/i.test(p) && money[k - 1]) words.push({ text: p, x0: x, x1: x + p.length * 5, ...y })
        else {
          words.push({ text: p, x0: left, x1: left + p.length * 6, ...y })
          left += p.length * 6 + 5
        }
      }
    })
  })
  out.push([page(words)])
  return out
}

const better = (a: LayoutResult, b: LayoutResult) => a.verified - b.verified || a.lines.length - b.lines.length

/** Turns the read lines into the statement the CTO check works on. */
function assemble(res: LayoutResult, text: string, chosen?: StatementLanguage): ParsedStatement {
  const language = chosen ?? res.language
  const warnings: string[] = []
  let spelled = 0
  const transactions: StatementTxn[] = res.lines.map((l, i) => {
    const description = l.description || '(no description)'
    const en = language === 'en' ? null : toEnglish(description, language)
    if (en && !en.complete) spelled += 1
    const marks = flagLine(en ? `${description} ${en.text}` : description, l.credit)
    return {
      id: `t${i + 1}`,
      date: l.date,
      description,
      ...(en && en.text !== description ? { descriptionEn: en.text } : {}),
      debit: l.debit,
      credit: l.credit,
      balance: l.balance,
      flags: l.uncertain ? ['uncertain', ...marks.flags] : marks.flags,
      excluded: marks.excluded,
      raw: l.printed,
      page: l.page,
      ...(l.corrected ? { note: l.corrected } : {}),
    }
  })
  let opening = res.openingBalance
  const first = transactions.findIndex((t) => t.balance != null)
  if (opening == null && first >= 0) {
    opening = Math.round((transactions[first]!.balance! - transactions.slice(0, first + 1).reduce((s, t) => s + t.credit - t.debit, 0)) * 100) / 100
  }
  const unsure = res.lines.filter((l) => l.uncertain).length
  if (!transactions.length) warnings.push('No transactions found. Check the text read from the file below, choose its language and read it again, or enter the lines by hand.')
  if (unsure) warnings.push(`${unsure} transaction(s) had nothing to confirm debit or credit: check them.`)
  const fixed = res.lines.filter((l) => l.corrected).length
  if (fixed) warnings.push(`${fixed} misread figure(s) were corrected from the running balance: they are marked, check them against the original.`)
  if (res.unread.length) warnings.push(`${res.unread.length} line(s) with a date and an amount could not be placed: ${res.unread.slice(0, 3).map((l) => `“${l.slice(0, 80)}”`).join('; ')}. Add them by hand if they are transactions.`)
  if (language !== 'en' && spelled) {
    warnings.push(`The statement is in ${LANGUAGE_NAMES[language]}. In ${spelled} line(s) some words are only spelled out in English letters: use “Translate” for a full translation.`)
  }
  return { transactions, openingBalance: opening, currency: res.currency, accountHint: accountHintOf(normalizeDigits(text)), period: res.period, warnings, language, verified: res.verified, checkable: res.checkable }
}

export interface ReadOptions {
  today?: Date
  /** The language the analyst chose, when the automatic one is wrong. */
  language?: StatementLanguage
}

export function readStatementPages(pages: DocPage[], text: string, opts: ReadOptions = {}): ParsedStatement {
  const layout = readLayout(pages, { today: opts.today })
  const parsed = assemble(layout, text, opts.language)
  // Nothing placed, or little of it adds up: the text on its own may read better (a layout scattered by the PDF).
  if (parsed.transactions.length && layout.verified >= parsed.transactions.length * 0.5) return parsed
  const plain = readStatementText(text, opts)
  return (plain.verified ?? 0) > layout.verified || !parsed.transactions.length ? plain : parsed
}

export function readStatementText(text: string, opts: ReadOptions = {}): ParsedStatement {
  let best: LayoutResult | null = null
  for (const pages of textPages(text)) {
    const res = readLayout(pages, { today: opts.today })
    if (!best || better(res, best) > 0) best = res
  }
  const parsed = assemble(best!, text, opts.language)
  const old = parseStatementText(text)
  // The older reader also counts lines the words alone decide; it wins only when it confirms or finds more.
  if ((old.verified ?? 0) > (parsed.verified ?? 0) || (old.verified === parsed.verified && old.transactions.length > parsed.transactions.length)) {
    const language = opts.language ?? best!.language
    return {
      ...old,
      currency: best!.currency,
      language,
      transactions: old.transactions.map((t) => {
        const en = language === 'en' ? null : toEnglish(t.description, language).text
        const marks = en && en !== t.description ? flagLine(`${t.description} ${en}`, t.credit) : null
        return en && marks ? { ...t, descriptionEn: en, flags: [...t.flags.filter((f) => f === 'uncertain'), ...marks.flags], excluded: marks.excluded } : t
      }),
    }
  }
  return parsed
}
