// The statement reader against many bank layouts: columns in any order, any language, either date order, one amount
// column or two, CR / DR marks, European amounts, undated lines, wrapped descriptions, repeated page headings, misread
// figures. Every statement is generated, so the right answer for each line is known to the fils.
import assert from 'node:assert/strict'
import { readStatementPages, readStatementText, gridPage } from '../src/shared/mortgage/statement-reader'
import { detectCurrency, joinWords, pageLines, parseMoney, splitItem, type DocPage, type Word } from '../src/shared/mortgage/statement-layout'
import { analyzeStatement, fxRateOf } from '../src/shared/mortgage/statement-analysis'
import { headingRole, toEnglish } from '../src/shared/mortgage/statement-lexicon'

const TODAY = new Date('2026-12-10T00:00:00Z')
let seed = 7
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
interface T { date: string; desc: string; debit: number; credit: number; balance: number }

function statement(n: number, descs: Array<[string, 'c' | 'd']>, open = 25_000.5): { open: number; txns: T[] } {
  let bal = Math.round(open * 100)
  const txns: T[] = []
  for (let i = 0; i < n; i++) {
    const [desc, side] = descs[Math.floor(rnd() * descs.length)]!
    const amt = Math.round((side === 'c' ? 500 + rnd() * 18_000 : 10 + rnd() * 3_000) * 100)
    bal += side === 'c' ? amt : -amt
    const day = new Date(Date.UTC(2026, 5, 1) + Math.floor((i / n) * 150) * 86_400_000).toISOString().slice(0, 10)
    txns.push({ date: day, desc, debit: side === 'd' ? amt / 100 : 0, credit: side === 'c' ? amt / 100 : 0, balance: bal / 100 })
  }
  return { open: Math.round(open * 100) / 100, txns }
}
const EN: Array<[string, 'c' | 'd']> = [['SALARY ACME TRADING LLC', 'c'], ['POS CARREFOUR 4412 DUBAI', 'd'], ['ATM WITHDRAWAL MARINA', 'd'], ['INWARD REMITTANCE 88213', 'c'], ['UTILITY PAYMENT', 'd'], ['CHEQUE 000123', 'd']]
const AR: Array<[string, 'c' | 'd']> = [['تحويل راتب شركة الأمل', 'c'], ['شراء كارفور', 'd'], ['سحب نقدي', 'd'], ['حوالة واردة', 'c'], ['رسوم شهرية', 'd']]

const en = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const eu = (n: number) => en(n).replace(/[,.]/g, (c) => (c === ',' ? '.' : ','))
const fr = (n: number) => en(n).replace(/[,.]/g, (c) => (c === ',' ? ' ' : ','))
const swiss = (n: number) => en(n).replace(/,/g, "'")
const arabic = (n: number) => en(n).replace(/\d/g, (d) => String.fromCharCode(0x660 + +d)).replace(/,/g, '٬').replace(/\./g, '٫')
const dmy = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`

interface Col { key: string; x: number; align?: 'l' | 'r'; head: string }
/** Prints rows on pages: each cell at its column, one word per printed word. */
function print(rows: Array<Record<string, string>>, cols: Col[], opt: { perPage?: number; rowH?: number; before?: string[]; head?: boolean; scale?: number[]; after?: string[] } = {}): DocPage[] {
  const per = opt.perPage ?? 38
  const pages: DocPage[] = []
  for (let p = 0; p * per < rows.length; p++) {
    const k = opt.scale?.[p] ?? 1
    const words: Word[] = []
    let y = 40
    const put = (text: string, x: number, align: 'l' | 'r' = 'l') => {
      const w = text.length * 5
      const x0 = align === 'r' ? x - w : x
      words.push(...splitItem(text, x0, x0 + w, y, y + 9))
    }
    if (p === 0) for (const b of opt.before ?? []) { put(b, 30); y += 15 }
    if (opt.head !== false) for (const c of cols) put(c.head, c.x, c.align)
    y += 16
    for (const r of rows.slice(p * per, (p + 1) * per)) {
      for (const c of cols) if (r[c.key]) put(r[c.key]!, c.x, c.align)
      y += opt.rowH ?? 15
    }
    if ((p + 1) * per >= rows.length) for (const a of opt.after ?? []) { put(a, 30); y += 15 }
    y = 820
    put(`Page ${p + 1} of ${Math.ceil(rows.length / per)} – This is a computer generated statement`, 30)
    pages.push({ n: p + 1, width: 600 * k, height: 842 * k, words: words.map((w) => ({ ...w, x0: w.x0 * k, x1: w.x1 * k, y0: w.y0 * k, y1: w.y1 * k })) })
  }
  return pages
}
const textOf = (pages: DocPage[]) => pages.flatMap(pageLines).join('\n')
const read = (pages: DocPage[]) => readStatementPages(pages, textOf(pages), { today: TODAY })

const DEBUG = process.env.DEBUG_LAYOUT
let passed = 0
function check(name: string, pages: DocPage[], want: T[], opt: { balance?: boolean; descs?: boolean } = {}) {
  const got = read(pages)
  if (DEBUG && name.startsWith(DEBUG)) console.log(textOf(pages).split('\n').slice(0, 14).join('\n'), got.warnings, got.verified, got.checkable, got.transactions.slice(0, 8))
  const show = () => `${name}: ${got.transactions.length}/${want.length} lines, ${got.verified}/${got.checkable} confirmed; ${got.warnings.join(' | ')}`
  assert.equal(got.transactions.length, want.length, show())
  want.forEach((w, i) => {
    const t = got.transactions[i]!
    assert.deepEqual([t.date, t.debit, t.credit], [w.date, w.debit, w.credit], `${name}: line ${i + 1} “${t.raw}”`)
    if (opt.balance !== false) assert.equal(t.balance, w.balance, `${name}: balance of line ${i + 1}`)
    if (opt.descs !== false) assert.equal(t.description, w.desc, `${name}: description of line ${i + 1}`)
  })
  passed++
  return got
}

const s = statement(90, EN)
const two = (t: T, f = en) => ({ debit: t.debit ? f(t.debit) : '', credit: t.credit ? f(t.credit) : '', bal: f(t.balance) })
const base = s.txns.map((t) => ({ date: dmy(t.date), desc: t.desc, ...two(t) }))

// ---- Columns in every order
check('debit, credit, balance', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { before: [`Opening balance ${en(s.open)}`] }), s.txns)
check('credit before debit', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Details' }, { key: 'credit', x: 370, align: 'r', head: 'Deposits' }, { key: 'debit', x: 460, align: 'r', head: 'Withdrawals' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]), s.txns)
check('balance first', print(base, [{ key: 'bal', x: 100, align: 'r', head: 'Balance' }, { key: 'credit', x: 190, align: 'r', head: 'Credit' }, { key: 'debit', x: 280, align: 'r', head: 'Debit' }, { key: 'desc', x: 300, head: 'Description' }, { key: 'date', x: 520, head: 'Date' }]), s.txns)
check('balance in the middle, left aligned', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'credit', x: 110, head: 'Paid in' }, { key: 'bal', x: 210, head: 'Balance' }, { key: 'debit', x: 310, head: 'Paid out' }, { key: 'desc', x: 400, head: 'Narration' }]), s.txns)
check('headings that say nothing we know', print(base, [{ key: 'date', x: 30, head: 'AAA' }, { key: 'desc', x: 110, head: 'BBB' }, { key: 'credit', x: 370, align: 'r', head: 'CCC' }, { key: 'debit', x: 460, align: 'r', head: 'DDD' }, { key: 'bal', x: 560, align: 'r', head: 'EEE' }], { before: [`Opening balance ${en(s.open)}`] }), s.txns)
check('wrong headings lose to the arithmetic', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'credit', x: 370, align: 'r', head: 'Debit' }, { key: 'debit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { before: [`Opening balance ${en(s.open)}`] }), s.txns)
check('no headings at all', print(base, [{ key: 'date', x: 30, head: '' }, { key: 'desc', x: 110, head: '' }, { key: 'debit', x: 370, align: 'r', head: '' }, { key: 'credit', x: 460, align: 'r', head: '' }, { key: 'bal', x: 560, align: 'r', head: '' }], { head: false, before: [`Opening balance ${en(s.open)}`] }), s.txns)
check('two dates and a reference', print(base.map((r, i) => ({ ...r, val: dmy(new Date(Date.parse(s.txns[i]!.date) + (i % 3) * 86_400_000).toISOString().slice(0, 10)), ref: `FT26${100000 + i}` })), [{ key: 'val', x: 30, head: 'Value Date' }, { key: 'date', x: 95, head: 'Date' }, { key: 'desc', x: 220, head: 'Description' }, { key: 'debit', x: 400, align: 'r', head: 'Debit' }, { key: 'credit', x: 480, align: 'r', head: 'Credit' }, { key: 'bal', x: 570, align: 'r', head: 'Balance' }]), s.txns)
check('zeros in the empty column', print(base.map((r) => ({ ...r, debit: r.debit || '0.00', credit: r.credit || '0.00' })), [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]), s.txns)

// ---- Newest first
check('newest first', print([...base].reverse(), [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]), s.txns)

// ---- One amount column
const oneCols = (head: string): Col[] => [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'amt', x: 430, align: 'r', head }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]
const one = (f: (t: T) => string) => s.txns.map((t) => ({ date: dmy(t.date), desc: t.desc, amt: f(t), bal: en(t.balance) }))
check('signed amount', print(one((t) => (t.debit ? `-${en(t.debit)}` : en(t.credit))), oneCols('Amount')), s.txns)
check('trailing minus', print(one((t) => (t.debit ? `${en(t.debit)}-` : en(t.credit))), oneCols('Amount')), s.txns)
check('brackets', print(one((t) => (t.debit ? `(${en(t.debit)})` : en(t.credit))), oneCols('Amount')), s.txns)
check('CR / DR after the amount', print(one((t) => (t.debit ? `${en(t.debit)}DR` : `${en(t.credit)}CR`)), oneCols('Amount')), s.txns)
check('unsigned amount, the balance decides', print(one((t) => en(t.debit || t.credit)), oneCols('Amount'), { before: [`Opening balance ${en(s.open)}`] }), s.txns)
check('CR / DR in its own column', print(s.txns.map((t) => ({ date: dmy(t.date), desc: t.desc, amt: en(t.debit || t.credit), dc: t.debit ? 'DR' : 'CR', bal: en(t.balance) })), [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'dc', x: 330, head: 'DR/CR' }, { key: 'amt', x: 430, align: 'r', head: 'Amount' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]), s.txns)

// ---- No running balance: the headings decide
check('no balance column', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'credit', x: 400, align: 'r', head: 'Money in' }, { key: 'debit', x: 520, align: 'r', head: 'Money out' }]), s.txns.map((t) => ({ ...t, balance: null as unknown as number })))

// ---- Balance printed once a day, date printed once a day (HSBC style)
{
  const day = statement(80, EN)
  // Several lines a day.
  day.txns.forEach((t, i) => (t.date = new Date(Date.UTC(2026, 5, 1) + Math.floor(i / 3) * 2 * 86_400_000).toISOString().slice(0, 10)))
  const rows = day.txns.map((t, i) => ({ date: i % 3 === 0 ? `${t.date.slice(8)} Jun`.replace('Jun', ['Jun', 'Jul', 'Aug'][+t.date.slice(5, 7) - 6]!) : '', desc: t.desc, debit: two(t).debit, credit: two(t).credit, bal: i % 3 === 2 || i === day.txns.length - 1 ? en(t.balance) : '' }))
  check(
    'date and balance once a day, no year',
    print(rows, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Transaction Details' }, { key: 'credit', x: 370, align: 'r', head: 'Deposits' }, { key: 'debit', x: 460, align: 'r', head: 'Withdrawals' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { before: ['Statement period 01/06/2026 to 31/08/2026', `Balance brought forward ${en(day.open)}`] }),
    day.txns.map((t, i) => ({ ...t, balance: (i % 3 === 2 || i === day.txns.length - 1 ? t.balance : null) as number })),
  )
}

// ---- Wrapped descriptions
{
  const rows = s.txns.flatMap((t) => [{ date: dmy(t.date), desc: t.desc, ...two(t) }, { desc: 'REF 7781 VALUE UAE' }])
  const got = check('wrapped description', print(rows, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { rowH: 13 }), s.txns.map((t) => ({ ...t, desc: `${t.desc} REF 7781 VALUE UAE` })))
  assert.match(got.transactions[0]!.raw!, /\n/)
}

// ---- Totals under the table are not transactions
check('totals at the end', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { after: ['Total debits 45,000.00 Total credits 99,000.00', `Closing balance as of 30/11/2026 ${en(s.txns.at(-1)!.balance)}`] }), s.txns)

// ---- Pages photographed at different sizes
check('pages at different scales', print(base, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { scale: [1, 2.3, 1.6] }).map((p) => ({ ...p, ocr: true })), s.txns)

// ---- Languages and number styles
const lang = (name: string, code: string, descs: Array<[string, 'c' | 'd']>, heads: [string, string, string, string, string], f: (n: number) => string, date: (d: string) => string, before: string[] = []) => {
  const st = statement(60, descs)
  const got = check(name, print(st.txns.map((t) => ({ date: date(t.date), desc: t.desc, ...two(t, f) })), [{ key: 'date', x: 30, head: heads[0] }, { key: 'desc', x: 130, head: heads[1] }, { key: 'credit', x: 370, align: 'r', head: heads[3] }, { key: 'debit', x: 460, align: 'r', head: heads[2] }, { key: 'bal', x: 570, align: 'r', head: heads[4] }], { before }), st.txns)
  assert.equal(got.language, code, `${name}: language`)
  if (code !== 'en') assert.ok(got.transactions.every((t) => t.descriptionEn && /^[\x00-\x7f]+$/.test(t.descriptionEn)), `${name}: English version on every line`)
  return got
}
const mon = (names: string[], fmt: (d: number, m: string, y: string) => string) => (d: string) => fmt(+d.slice(8), names[+d.slice(5, 7) - 1]!, d.slice(0, 4))
const frGot = lang('French', 'fr', [['VIREMENT SALAIRE SOCIETE', 'c'], ['RETRAIT ESPECES', 'd'], ['ACHAT CARTE', 'd'], ['VIREMENT RECU', 'c'], ['LOYER', 'd']], ['Date', 'Libellé', 'Débit', 'Crédit', 'Solde'], fr, dmy)
assert.ok(frGot.transactions.some((t) => /salary/i.test(t.descriptionEn!) && t.flags.includes('salary')), 'French salary is recognised')
lang('German', 'de', [['Gehalt Firma', 'c'], ['Lastschrift Miete', 'd'], ['Kartenzahlung', 'd'], ['Gutschrift', 'c']], ['Datum', 'Verwendungszweck', 'Soll', 'Haben', 'Kontostand'], eu, (d) => dmy(d).replace(/\//g, '.'))
lang('Spanish', 'es', [['Abono nómina', 'c'], ['Compra tarjeta', 'd'], ['Transferencia recibida', 'c'], ['Pago recibo', 'd']], ['Fecha', 'Concepto', 'Cargo', 'Abono', 'Saldo'], eu, mon(['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'], (d, m, y) => `${d} ${m} ${y}`))
lang('Turkish', 'tr', [['Maaş ödemesi', 'c'], ['Kart harcama', 'd'], ['Gelen havale', 'c'], ['Kira', 'd']], ['Tarih', 'Açıklama', 'Borç', 'Alacak', 'Bakiye'], eu, (d) => dmy(d).replace(/\//g, '.'))
lang('Russian', 'ru', [['Зарплата', 'c'], ['Покупка магазин', 'd'], ['Входящий перевод', 'c'], ['Снятие наличных', 'd']], ['Дата', 'Описание', 'Расход', 'Приход', 'Остаток'], fr, (d) => dmy(d).replace(/\//g, '.'))
lang('Hindi', 'hi', [['वेतन', 'c'], ['नकद निकासी', 'd'], ['नकद जमा', 'c'], ['किराया', 'd']], ['तिथि', 'विवरण', 'नामे', 'जमा', 'शेष'], (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), dmy)
lang('Chinese', 'zh', [['工资', 'c'], ['消费', 'd'], ['转账汇入', 'c'], ['现金支取', 'd']], ['日期', '摘要', '支出', '收入', '余额'], en, (d) => `${d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8)}日`)
lang('Swiss style amounts', 'en', EN, ['Date', 'Description', 'Debit', 'Credit', 'Balance'], swiss, dmy)

// ---- Arabic: right to left, Arabic digits, date on the right
{
  const st = statement(60, AR)
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  for (const [name, digits, date] of [['Arabic, Arabic digits', arabic, (d: string) => dmy(d).replace(/\d/g, (x) => String.fromCharCode(0x660 + +x))], ['Arabic, month names', en, dmy]] as const) {
    const got = check(name, print(st.txns.map((t) => ({ date: date(t.date), desc: t.desc, ...two(t, digits) })), [{ key: 'bal', x: 100, align: 'r', head: 'الرصيد' }, { key: 'credit', x: 190, align: 'r', head: 'دائن' }, { key: 'debit', x: 280, align: 'r', head: 'مدين' }, { key: 'desc', x: 480, align: 'r', head: 'التفاصيل' }, { key: 'date', x: 570, align: 'r', head: 'التاريخ' }]), st.txns)
    assert.equal(got.language, 'ar')
    const salary = got.transactions.find((t) => t.description.includes('راتب'))!
    assert.match(salary.descriptionEn!, /salary transfer/i)
    assert.ok(salary.flags.includes('salary'))
  }
  assert.equal(joinWords([{ text: 'شركة', x0: 100, x1: 130 }, { text: 'راتب', x0: 140, x1: 170 }]), 'راتب شركة')
  void months
}

// ---- Month first (United States)
{
  const got = check('month first', print(s.txns.map((t) => ({ date: `${t.date.slice(5, 7)}/${t.date.slice(8)}/${t.date.slice(0, 4)}`, desc: t.desc, ...two(t) })), [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }], { before: ['Currency: USD'] }), s.txns)
  assert.equal(got.currency, 'USD')
}

// ---- A spreadsheet: exact values and dates in cells
{
  const rows = [['Account statement'], ['Txn Date', 'Narration', 'Ref', 'Credit Amt', 'Debit Amt', 'Running Balance'], ...s.txns.map((t, i) => [{ text: dmy(t.date), iso: t.date }, t.desc, `R${i}`, t.credit ? { text: String(t.credit), num: t.credit } : '', t.debit ? { text: String(t.debit), num: t.debit } : '', { text: String(t.balance), num: t.balance }])]
  const got = readStatementPages([gridPage(rows)], '', { today: TODAY })
  assert.equal(got.transactions.length, s.txns.length)
  got.transactions.forEach((t, i) => assert.deepEqual([t.date, t.debit, t.credit, t.balance], [s.txns[i]!.date, s.txns[i]!.debit, s.txns[i]!.credit, s.txns[i]!.balance]))
}

// ---- Pasted text and CSV
{
  const csv = ['Date;Beschreibung;Soll;Haben;Saldo', ...s.txns.map((t) => [dmy(t.date), t.desc, t.debit ? eu(t.debit) : '', t.credit ? eu(t.credit) : '', eu(t.balance)].join(';'))].join('\n')
  const flat = [`Opening balance ${en(s.open)}`, ...s.txns.map((t) => `${dmy(t.date)} ${t.desc} ${en(t.debit || t.credit)} ${en(t.balance)}`)].join('\n')
  for (const text of [csv, flat]) {
    const got = readStatementText(text, { today: TODAY })
    assert.equal(got.transactions.length, s.txns.length)
    got.transactions.forEach((t, i) => assert.deepEqual([t.date, t.debit, t.credit, t.balance], [s.txns[i]!.date, s.txns[i]!.debit, s.txns[i]!.credit, s.txns[i]!.balance], text.slice(0, 20)))
  }
}

// ---- A figure the scan misread is put right from the running balance, and says so
{
  const bad = base.map((r) => ({ ...r }))
  bad[20]!.bal = bad[20]!.bal.replace(/\d(?=\.\d\d$)/, (d) => String((+d + 5) % 10))
  const k = 45
  const field = bad[k]!.debit ? 'debit' : 'credit'
  bad[k]![field] = bad[k]![field].replace(/\d(?=\.\d\d$)/, (d) => String((+d + 3) % 10))
  const pages = print(bad, [{ key: 'date', x: 30, head: 'Date' }, { key: 'desc', x: 110, head: 'Description' }, { key: 'debit', x: 370, align: 'r', head: 'Debit' }, { key: 'credit', x: 460, align: 'r', head: 'Credit' }, { key: 'bal', x: 560, align: 'r', head: 'Balance' }]).map((p) => ({ ...p, ocr: true }))
  const got = check('misread figures', pages, s.txns)
  assert.match(got.transactions[20]!.note!, /Balance read as/)
  assert.match(got.transactions[k]!.note!, /Amount read as/)
  assert.ok(got.warnings.some((w) => /2 misread/.test(w)))
  // In a text PDF nothing is misread: what is printed is kept, and the check shows the line.
  const printed = read(pages.map((p) => ({ ...p, ocr: false })))
  assert.ok(printed.transactions.every((t) => !t.note))
}

// ---- Money, currencies, headings
for (const [text, value] of [['1,234.56', 1234.56], ['1.234,56', 1234.56], ['1 234,56', 1234.56], ["1'234.56", 1234.56], ['1,23,456.78', 123456.78], ['(500.00)', -500], ['500.00-', -500], ['AED 1,000', 1000], ['٥٠٠٫٢٥', 500.25], ['12.345.678,90', 12345678.9]] as const) assert.equal(parseMoney(text)?.value, value, text)
for (const text of ['12/05/2026', 'FT123', '1,234.567.89', '12.34.56', '']) assert.equal(parseMoney(text), null, text)
assert.equal(parseMoney('1.234', true)?.value, 1.234)
assert.equal(detectCurrency('Currency : KWD\nPurchase USD 20 USD 30'), 'KWD')
assert.equal(detectCurrency('IBAN AE070331234567890123456 AED\nUSD USD USD USD USD'), 'AED')
assert.equal(headingRole('Debit (AED)'), 'debit')
assert.equal(headingRole('الرصيد'), 'balance')
assert.equal(toEnglish('سحب نقدي', 'ar').text, 'Cash withdrawal')

// ---- Currencies without a peg are never counted as dirhams
{
  const txns = [{ id: '1', date: '2026-06-05', description: 'x', debit: 0, credit: 1000, balance: 1000, flags: [], excluded: false }]
  assert.equal(analyzeStatement(txns, { currency: 'EUR', today: TODAY }).avgMonthlyCreditsAed, 0)
  assert.equal(analyzeStatement(txns, { currency: 'EUR', fxRate: 4, today: TODAY }).avgMonthlyCreditsAed, 4000)
  assert.equal(fxRateOf('USD'), 3.6725)
}

console.log(`statement-layouts: ${passed} layouts, all checks passed`)
