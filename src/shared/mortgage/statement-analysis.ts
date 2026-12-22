/**
 * Bank statement reading for the CTO (credit turnover) and average balance checks UAE banks ask for.
 *
 * The text comes from a PDF's text layer or from OCR, in any language. Reading does not depend on the
 * words: every transaction line has a date and amounts, and whether an amount is a credit or a debit is
 * decided from the running balance (balance went up = credit). Words are only a fallback and a way to
 * flag returned cheques, transfers between the client's own accounts, loan credits and repeating debits.
 *
 * The figures follow the Betterway "CTO Calculation" and "Average Balance" workbooks:
 *  - CTO per month = sum of the month's counted credits; average over the full months used;
 *  - average balance per month = sum of each day's closing balance ÷ the days the statement covers.
 *
 * Exactness: amounts are added in fils (whole numbers), every line is checked against the balance the bank
 * printed, and a month the statement only partly covers (it starts or ends mid-month) is shown but left out of
 * the averages, as banks do. The statement period is read from the text when printed, else assumed from the
 * transactions; it can be corrected.
 */

export type TxnFlag =
  | 'returned_cheque'
  | 'own_transfer'
  | 'loan_credit'
  | 'reversal'
  | 'cash_deposit'
  | 'salary'
  | 'uncertain'
  /** A loan or credit card repayment: counted as a debt in the DBR. */
  | 'debt_payment'
  /** The analyst set the line's type: keyword guesses no longer apply to it. */
  | 'reviewed';

export const TXN_FLAGS: readonly TxnFlag[] = ['returned_cheque', 'own_transfer', 'loan_credit', 'reversal', 'cash_deposit', 'salary', 'uncertain', 'debt_payment', 'reviewed'];

/** The dates the statement covers (YYYY-MM-DD, both days included). */
export interface StatementPeriod {
  from: string;
  to: string;
}

export interface StatementTxn {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  description: string;
  debit: number;
  credit: number;
  balance: number | null;
  flags: TxnFlag[];
  /** Left out of the CTO (own transfers, loan credits, reversals by default; the analyst can change it). */
  excluded: boolean;
}

export interface ParsedStatement {
  transactions: StatementTxn[];
  openingBalance: number | null;
  currency: string;
  accountHint: string;
  /** The period printed on the statement; null when the text does not show one. */
  period: StatementPeriod | null;
  warnings: string[];
}

// ---------------------------------------------------------------- text normalisation

const DIGIT_BLOCKS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0x0e50, 0xff10]; // Arabic-Indic, Persian, Devanagari, Bengali, Thai, full-width

/** Turns every script's digits into 0-9 and Arabic decimal / thousands marks into . and , */
export function normalizeDigits(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    const block = DIGIT_BLOCKS.find((b) => code >= b && code <= b + 9);
    if (block != null) out += String(code - block);
    else if (ch === '\u066B') out += '.';
    else if (ch === '\u066C' || ch === '\u060C') out += ',';
    else if (ch === '\u2212') out += '-';
    else out += ch;
  }
  return out;
}

const MONTHS: Record<string, number> = {};
[
  ['jan', 'january', 'janv', 'janvier', 'يناير', 'كانون الثاني', 'jänner', 'enero', 'ocak'],
  ['feb', 'february', 'févr', 'fevr', 'février', 'فبراير', 'شباط', 'febrero', 'şubat'],
  ['mar', 'march', 'mars', 'مارس', 'آذار', 'marzo', 'mart'],
  ['apr', 'april', 'avr', 'avril', 'أبريل', 'ابريل', 'إبريل', 'نيسان', 'abril', 'nisan'],
  ['may', 'mai', 'مايو', 'أيار', 'mayo', 'mayıs'],
  ['jun', 'june', 'juin', 'يونيو', 'حزيران', 'junio', 'haziran'],
  ['jul', 'july', 'juil', 'juillet', 'يوليو', 'تموز', 'julio', 'temmuz'],
  ['aug', 'august', 'août', 'aout', 'أغسطس', 'اغسطس', 'آب', 'agosto', 'ağustos'],
  ['sep', 'sept', 'september', 'septembre', 'سبتمبر', 'أيلول', 'septiembre', 'eylül'],
  ['oct', 'october', 'octobre', 'أكتوبر', 'اكتوبر', 'تشرين الأول', 'octubre', 'ekim'],
  ['nov', 'november', 'novembre', 'نوفمبر', 'تشرين الثاني', 'noviembre', 'kasım'],
  ['dec', 'december', 'déc', 'dec.', 'décembre', 'ديسمبر', 'كانون الأول', 'diciembre', 'aralık'],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));
const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

const pad = (n: number) => String(n).padStart(2, '0');
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);
const validDate = (y: number, m: number, d: number) =>
  y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();

/** First date on the line, as YYYY-MM-DD, and the text it was found in. Day-first like UAE banks. */
export function findDate(line: string): { iso: string; match: string } | null {
  const iso = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso && validDate(+iso[1]!, +iso[2]!, +iso[3]!)) return { iso: `${iso[1]}-${pad(+iso[2]!)}-${pad(+iso[3]!)}`, match: iso[0] };
  const dmy = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmy) {
    let d = +dmy[1]!, m = +dmy[2]!;
    const y = fullYear(+dmy[3]!);
    if (m > 12 && d <= 12) [d, m] = [m, d];
    if (validDate(y, m, d)) return { iso: `${y}-${pad(m)}-${pad(d)}`, match: dmy[0] };
  }
  const named = line.match(new RegExp(`(\\d{1,2})[\\s\\-/.]*(${MONTH_ALT})[\\s\\-/.,]*(\\d{2,4})`, 'i'));
  if (named) {
    const m = MONTHS[named[2]!.toLowerCase()]!;
    const y = fullYear(+named[3]!);
    if (validDate(y, m, +named[1]!)) return { iso: `${y}-${pad(m)}-${pad(+named[1]!)}`, match: named[0] };
  }
  const named2 = line.match(new RegExp(`(${MONTH_ALT})[\\s\\-/.]*(\\d{1,2})[\\s,]+(\\d{4})`, 'i'));
  if (named2) {
    const m = MONTHS[named2[1]!.toLowerCase()]!;
    if (validDate(+named2[3]!, m, +named2[2]!)) return { iso: `${named2[3]}-${pad(m)}-${pad(+named2[2]!)}`, match: named2[0] };
  }
  return null;
}

interface AmountToken {
  value: number;
  marker: 'cr' | 'dr' | null;
}

/** Money amounts on a line (with 2 decimals when the line has any), in reading order. */
export function findAmounts(text: string): AmountToken[] {
  const re = /(-?)\(?(\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+[.,]\d{2}|\d+)\)?\s*(cr|dr|c|d|دائن|مدين)?(?![\d\p{L}])/giu;
  const all: Array<AmountToken & { decimals: boolean; digits: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let raw = m[2]!;
    // 1.234,56 (European) -> 1234.56 ; 1,234.56 -> 1234.56 ; 1 234.56 -> 1234.56
    if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(raw)) raw = raw.replace(/\./g, '').replace(',', '.');
    else if (/,\d{2}$/.test(raw) && !raw.includes('.') && !/^\d{1,3}(,\d{3})+$/.test(raw)) raw = raw.replace(',', '.');
    raw = raw.replace(/,/g, '');
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const mk = (m[3] || '').toLowerCase();
    const marker = mk === 'cr' || mk === 'c' || mk === 'دائن' ? 'cr' : mk === 'dr' || mk === 'd' || mk === 'مدين' ? 'dr' : null;
    const neg = m[1] === '-' || m[0].includes('(');
    all.push({ value: neg ? -value : value, marker, decimals: /\.\d{1,2}$/.test(raw), digits: raw.replace(/\D/g, '').length });
  }
  const anyDecimals = all.some((a) => a.decimals);
  return all
    // Reference / account / cheque numbers: long plain digit runs without decimals.
    .filter((a) => (anyDecimals ? a.decimals : a.digits <= 9))
    .map(({ value, marker }) => ({ value, marker }));
}

// ---------------------------------------------------------------- statement period

const DAY_MS = 86_400_000;
const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && validDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;
const monthEnd = (mk: string) => `${mk}-${pad(new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate())}`;

/** Every date on a line, in reading order, with where it starts and ends. */
function datesOn(line: string): Array<{ iso: string; start: number; end: number }> {
  const out: Array<{ iso: string; start: number; end: number }> = [];
  let work = line;
  for (let i = 0; i < 6; i++) {
    const d = findDate(work);
    if (!d) break;
    const start = work.indexOf(d.match);
    out.push({ iso: d.iso, start, end: start + d.match.length });
    work = work.slice(0, start) + ' '.repeat(d.match.length) + work.slice(start + d.match.length);
  }
  return out.sort((a, b) => a.start - b.start);
}

const PERIOD_WORDS = /\b(period|from|between|statement (date|of|for)|for the period)\b|للفترة|الفترة|من تاريخ|\bdu\b|période|período|zeitraum/i;
const PERIOD_JOIN = /^[\s:]*(to|till|until|through|thru|-|–|—|إلى|الى|حتى|au|bis|hasta)[\s:]*$/i;

/**
 * The period printed on the statement ("Statement period 01/06/2026 to 30/11/2026", "From 01-Jun-2026 To
 * 30-Nov-2026", "للفترة من … إلى …"). Statements joined from several monthly ones print several periods: the
 * whole span is returned. A posting date and value date on a transaction line are not a period (they sit days
 * apart and the line carries amounts).
 */
export function parseStatementPeriod(text: string): StatementPeriod | null {
  let from = '';
  let to = '';
  for (const raw of normalizeDigits(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length > 200) continue;
    const dates = datesOn(line);
    if (dates.length < 2) continue;
    const [a, b] = [dates[0]!, dates[1]!];
    const joined = PERIOD_JOIN.test(line.slice(a.end, b.start));
    if (!joined && !PERIOD_WORDS.test(line)) continue;
    const lo = a.iso < b.iso ? a.iso : b.iso;
    const hi = a.iso < b.iso ? b.iso : a.iso;
    if (dayNumber(hi) - dayNumber(lo) < 20) continue;
    let rest = line;
    for (const d of [b, a]) rest = rest.slice(0, d.start) + ' ' + rest.slice(d.end);
    if (findAmounts(rest).filter((t) => Math.abs(t.value) >= 32).length > 1) continue;
    if (!from || lo < from) from = lo;
    if (!to || hi > to) to = hi;
  }
  return from && to ? { from, to } : null;
}

/**
 * The period assumed when the statement does not print one: from the 1st of the first transaction's month
 * (a statement normally starts with the month) to the end of the last transaction's month, but never after the
 * day the statement was added (asOf), when it cannot have covered later days.
 */
export function defaultStatementPeriod(dates: string[], asOf?: string): StatementPeriod | null {
  const sorted = dates.filter(isIsoDate).sort();
  if (!sorted.length) return null;
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  let to = monthEnd(last.slice(0, 7));
  if (asOf && isIsoDate(asOf) && asOf < to) to = asOf < last ? last : asOf;
  return { from: `${first.slice(0, 7)}-01`, to };
}

// ---------------------------------------------------------------- keywords (fallback + flags)

const KW = {
  credit: /\b(credit|cr\.?|deposit|salary|sal\b|payroll|inward|received|refund|transfer from|tt in|ipp in|inward remittance)|إيداع|ايداع|راتب|دائن|حوالة واردة|versement|crédit|gutschrift|abono|maaş/i,
  debit: /\b(debit|dr\.?|withdraw|withdrawal|purchase|pos\b|atm|payment|charges?|fee|transfer to|outward|emi|instal?ment)|سحب|مدين|شراء|رسوم|دفع|حوالة صادرة|retrait|débit|lastschrift|cargo|ödeme/i,
  returned: /\b(return(ed)?|bounced?|unpaid|dishonou?r|insufficient|rtn|chq\s*ret)|مرتجع|شيك مرتد|راجع|impayé/i,
  ownTransfer: /\b(own account|own a\/c|between (my|own) accounts|self transfer|to self|from self|internal transfer|sweep|fund transfer.*same name)|بين حساباتي|تحويل ذاتي|نفس الحساب/i,
  loanCredit: /\b(loan (disburs|credit|proceeds)|personal loan|pl disb|finance disburs|credit card (cash|transfer)|cc payment received)|صرف قرض|قرض شخصي|تمويل شخصي/i,
  reversal: /\b(reversal|reversed|rev\b|refund of|chargeback)|عكس|استرداد/i,
  cash: /\b(cash dep|cash deposit|cdm|atm dep)|إيداع نقدي|ايداع نقدي/i,
  salary: /\b(salary|payroll|wps|sal\b)|راتب|رواتب/i,
  opening: /\b(opening balance|balance (brought|b\/)?\s*f(orwar)?d|b\/f|previous balance|balance at (the )?(start|beginning))|الرصيد الافتتاحي|رصيد سابق|رصيد افتتاحي|solde (initial|précédent)/i,
  closingOnly: /\b(closing balance|balance c\/f|carried forward|total (credits|debits)|page \d+ of)|الرصيد الختامي|المجموع/i,
};

// ---------------------------------------------------------------- parsing

/** Reads transactions from the text lines of one statement. */
export function parseStatementText(text: string): ParsedStatement {
  const lines = normalizeDigits(text)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const warnings: string[] = [];
  let openingBalance: number | null = null;
  const currency = /\bUSD\b|US\$|دولار/i.test(text) && !/\bAED\b|درهم/i.test(text) ? 'USD' : 'AED';
  const accountHint = (text.match(/(?:account|a\/c|iban|رقم الحساب)[^\n]{0,8}?([A-Z]{2}\d{2}[\dA-Z ]{10,30}|\d{6,20})/i)?.[1] ?? '').replace(/\s+/g, '').slice(-8);

  interface Raw { date: string; description: string; amounts: AmountToken[] }
  const raws: Raw[] = [];
  for (const line of lines) {
    if (KW.opening.test(line) && openingBalance == null) {
      const a = findAmounts(line);
      if (a.length) openingBalance = a[a.length - 1]!.value * (a[a.length - 1]!.marker === 'dr' ? -1 : 1);
      continue;
    }
    if (KW.closingOnly.test(line)) continue;
    const d = findDate(line);
    if (!d) {
      // Wrapped description: belongs to the transaction above when it carries no amounts of its own.
      const last = raws[raws.length - 1];
      if (last && findAmounts(line).length === 0 && line.length < 120) last.description = `${last.description} ${line}`.trim();
      continue;
    }
    // A second date (value date) is common: drop every date before reading amounts.
    let rest = line.replace(d.match, ' ');
    let again = findDate(rest);
    while (again) {
      rest = rest.replace(again.match, ' ');
      again = findDate(rest);
    }
    const amounts = findAmounts(rest);
    if (!amounts.length) continue;
    const description = rest.replace(/-?\(?\d[\d,.\s]*\)?\s*(cr|dr)?(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').trim();
    raws.push({ date: d.iso, description, amounts });
  }

  // Newest-first statements are read oldest-first so the running balance works.
  if (raws.length > 1 && raws[0]!.date > raws[raws.length - 1]!.date) raws.reverse();

  const txns: StatementTxn[] = [];
  let prevBal: number | null = openingBalance;
  raws.forEach((r, idx) => {
    const a = r.amounts;
    const flags: TxnFlag[] = [];
    let credit = 0;
    let debit = 0;
    let balance: number | null = null;

    if (a.length >= 2) {
      const balTok = a[a.length - 1]!;
      balance = balTok.marker === 'dr' ? -Math.abs(balTok.value) : balTok.value;
      const movers = a.slice(0, -1).filter((t) => t.value !== 0);
      const amount = Math.abs(movers[movers.length - 1]?.value ?? 0);
      if (prevBal != null && amount > 0) {
        const delta = Math.round((balance - prevBal) * 100) / 100;
        if (Math.abs(delta - amount) < 0.011) credit = amount;
        else if (Math.abs(delta + amount) < 0.011) debit = amount;
        else if (Math.abs(Math.abs(delta) - movers.reduce((s, t) => s + Math.abs(t.value), 0)) < 0.011 && movers.length > 1) {
          // Debit and credit columns both filled on one line.
          credit = Math.abs(movers.find((t) => t.value > 0)?.value ?? 0);
          debit = amount - credit > 0 ? amount - credit : 0;
        }
      }
      if (!credit && !debit && amount > 0) {
        // Separate debit / credit columns with a 0 in the empty one: [debit, credit, balance].
        if (a.length >= 3 && a[a.length - 3]!.value === 0) credit = Math.abs(a[a.length - 2]!.value);
        else if (a.length >= 3 && a[a.length - 2]!.value === 0) debit = Math.abs(a[a.length - 3]!.value);
        else if (movers[movers.length - 1]!.marker === 'cr') credit = amount;
        else if (movers[movers.length - 1]!.marker === 'dr' || movers[movers.length - 1]!.value < 0) debit = amount;
        else if (KW.credit.test(r.description) && !KW.debit.test(r.description)) credit = amount;
        else if (KW.debit.test(r.description)) debit = amount;
        else {
          debit = amount;
          flags.push('uncertain');
        }
      }
    } else {
      const t = a[0]!;
      const amount = Math.abs(t.value);
      if (t.marker === 'cr' || (t.value > 0 && KW.credit.test(r.description) && !KW.debit.test(r.description))) credit = amount;
      else if (t.marker === 'dr' || t.value < 0 || KW.debit.test(r.description)) debit = amount;
      else {
        debit = amount;
        flags.push('uncertain');
      }
    }
    if (balance == null && prevBal != null) balance = Math.round((prevBal + credit - debit) * 100) / 100;
    if (balance != null) prevBal = balance;

    const desc = r.description;
    if (KW.returned.test(desc)) flags.push('returned_cheque');
    if (KW.ownTransfer.test(desc)) flags.push('own_transfer');
    if (credit > 0 && KW.loanCredit.test(desc)) flags.push('loan_credit');
    if (KW.reversal.test(desc)) flags.push('reversal');
    if (credit > 0 && KW.cash.test(desc)) flags.push('cash_deposit');
    if (credit > 0 && KW.salary.test(desc)) flags.push('salary');
    const excluded = credit > 0 && (flags.includes('own_transfer') || flags.includes('loan_credit') || flags.includes('reversal') || flags.includes('returned_cheque'));
    txns.push({ id: `t${idx + 1}`, date: r.date, description: desc || '(no description)', debit, credit, balance, flags, excluded });
  });

  if (openingBalance == null && txns[0]?.balance != null) {
    openingBalance = Math.round((txns[0].balance - txns[0].credit + txns[0].debit) * 100) / 100;
  }
  if (!txns.length) warnings.push('No transactions found. If this is a scan, check the OCR text, or enter the figures by hand.');
  const unsure = txns.filter((t) => t.flags.includes('uncertain')).length;
  if (unsure) warnings.push(`${unsure} transaction(s) had no running balance to confirm debit or credit: check them.`);
  return { transactions: txns, openingBalance, currency, accountHint, period: parseStatementPeriod(text), warnings };
}

// ---------------------------------------------------------------- line types (what the analyst picks per line)

export type LineType =
  | 'income'
  | 'salary'
  | 'cash'
  | 'own_transfer'
  | 'loan'
  | 'refund'
  | 'returned'
  | 'payment'
  | 'debt';

interface LineTypeDef {
  value: LineType;
  label: string;
  flags: TxnFlag[];
  /** Counted in the CTO by default (credits only). */
  counted: boolean;
}

/** Types a credit can have, and what each means for the CTO. */
export const CREDIT_TYPES: readonly LineTypeDef[] = [
  { value: 'income', label: 'Income', flags: [], counted: true },
  { value: 'salary', label: 'Salary', flags: ['salary'], counted: true },
  { value: 'cash', label: 'Cash deposit', flags: ['cash_deposit'], counted: true },
  { value: 'own_transfer', label: 'Own transfer', flags: ['own_transfer'], counted: false },
  { value: 'loan', label: 'Loan received', flags: ['loan_credit'], counted: false },
  { value: 'refund', label: 'Refund / reversal', flags: ['reversal'], counted: false },
  { value: 'returned', label: 'Returned cheque', flags: ['returned_cheque'], counted: false },
];

/** Types a debit can have. */
export const DEBIT_TYPES: readonly LineTypeDef[] = [
  { value: 'payment', label: 'Payment', flags: [], counted: false },
  { value: 'debt', label: 'Loan / card payment', flags: ['debt_payment'], counted: false },
  { value: 'own_transfer', label: 'Own transfer', flags: ['own_transfer'], counted: false },
  { value: 'returned', label: 'Returned cheque', flags: ['returned_cheque'], counted: false },
];

/** The type a line has now, from its flags (the first matching type wins). */
export function lineType(t: Pick<StatementTxn, 'credit' | 'flags'>): LineType {
  const list = t.credit > 0 ? CREDIT_TYPES : DEBIT_TYPES;
  const has = (f: TxnFlag) => t.flags.includes(f);
  const order: LineType[] = t.credit > 0 ? ['returned', 'own_transfer', 'loan', 'refund', 'salary', 'cash'] : ['returned', 'own_transfer', 'debt'];
  for (const v of order) {
    const def = list.find((d) => d.value === v)!;
    if (def.flags.every(has)) return v;
  }
  return t.credit > 0 ? 'income' : 'payment';
}

/** A line with the type the analyst picked: its flags replaced, marked reviewed, counted as the type says. */
export function withLineType(t: StatementTxn, type: LineType): StatementTxn {
  const list = t.credit > 0 ? CREDIT_TYPES : DEBIT_TYPES;
  const def = list.find((d) => d.value === type) ?? list[0]!;
  return { ...t, flags: [...def.flags, 'reviewed'], excluded: t.credit > 0 ? !def.counted : false };
}

// ---------------------------------------------------------------- analysis

export interface MonthFigures {
  month: string; // YYYY-MM
  label: string; // Apr'26
  credits: number; // counted credits (CTO)
  creditsAll: number;
  debits: number;
  creditCount: number;
  excludedCredits: number;
  returnedCheques: number;
  cashDeposits: number;
  salaryCredits: number;
  openingBalance: number | null;
  closingBalance: number | null;
  /** Sum of each covered day's closing balance ÷ the days covered; null when a day's balance is not known. */
  avgDailyBalance: number | null;
  minDailyBalance: number | null;
  /** Opening + all credits − debits = closing, to the fils. */
  balanceMatches: boolean | null;
  /** First and last day of the month the statement covers. */
  firstDay: number;
  lastDay: number;
  daysCovered: number;
  daysInMonth: number;
  /** The statement covers only part of the month: shown, not used in the averages. */
  partial: boolean;
  /** Used in the averages (a full month within the latest months asked for). */
  inAverage: boolean;
}

export interface StatementCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

/** A line whose printed balance is not the previous balance plus its credit minus its debit. */
export interface LineIssue {
  id: string;
  date: string;
  description: string;
  /** Previous balance + credit − debit. */
  expected: number;
  /** The balance on the statement. */
  printed: number;
  difference: number;
}

export interface StatementAnalysis {
  months: MonthFigures[];
  /** The period the figures use, and whether it was assumed (not printed on the statement or entered). */
  period: StatementPeriod | null;
  periodAssumed: boolean;
  /** Counted credits over the whole period. */
  totalCredits: number;
  /** Counted credits in the months used for the averages, and how many months those are. */
  averageCredits: number;
  averageMonths: number;
  avgMonthlyCredits: number;
  last6Credits: number;
  last12Credits: number;
  avgBalance: number;
  /** Every month used for the average balance has a known balance on every day. */
  balanceKnown: boolean;
  lowestBalance: number | null;
  openingBalance: number | null;
  closingBalance: number | null;
  currency: string;
  /** AED figures (USD statements converted at the CBUAE peg). */
  avgMonthlyCreditsAed: number;
  avgBalanceAed: number;
  regularDebits: Array<{ description: string; amount: number; months: number; /** marked a loan / card payment (true), marked something else (false), not reviewed (null) */ debt: boolean | null }>;
  topPayer: { name: string; share: number } | null;
  lineIssues: LineIssue[];
  /** Things to know about how the figures were worked out (assumed period, part months…). */
  notes: string[];
  checks: StatementCheck[];
}

export const USD_PEG = 3.6725;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Adds money in fils, so 0.10 + 0.20 is 0.30 exactly. */
export const sumMoney = (values: number[]) => values.reduce((s, v) => s + Math.round(v * 100), 0) / 100;
const monthLabelOf = (mk: string) => `${MONTH_SHORT[Number(mk.slice(5, 7)) - 1]}'${mk.slice(2, 4)}`;
const dayLabelOf = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const fmt2 = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Short payer / payee key from a transaction description (numbers and banking words removed). */
export function counterparty(desc: string): string {
  return desc
    .toLowerCase()
    .replace(/[\d/\\:#*-]+/g, ' ')
    .replace(/\b(ref|trn|txn|no|inward|outward|transfer|tt|ipp|ft|from|to|by|credit|debit|pos|atm|aed|usd)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 3)
    .join(' ');
}

export interface AnalyzeOptions {
  /** Balance at the start of the period (before the first line). */
  openingBalance?: number | null;
  currency?: string;
  /** The statement period; assumed from the transactions when not given. */
  period?: StatementPeriod | null;
  /** Use only the latest this-many full months for the averages (6 salaried, 12 self-employed). */
  window?: number;
  /** For the age of the statement and the assumed period. */
  today?: Date;
}

export function analyzeStatement(transactions: StatementTxn[], opts: AnalyzeOptions = {}): StatementAnalysis {
  const currency = opts.currency || 'AED';
  const today = opts.today ?? new Date();
  const todayIso = today.toISOString().slice(0, 10);
  // The lines in the statement's own order (the bank worked its running balance out in this order), and oldest
  // first for the months and days (lines of one day keep the statement's order: the sort is stable).
  const inOrder = transactions.filter((t) => isIsoDate(t.date));
  const txns = [...inOrder].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const notes: string[] = [];

  // ---- The period
  const given = opts.period && isIsoDate(opts.period.from) && isIsoDate(opts.period.to) && opts.period.from <= opts.period.to ? opts.period : null;
  let period = given ?? defaultStatementPeriod(txns.map((t) => t.date), todayIso);
  const periodAssumed = !given && !!period;
  if (period && txns.length) {
    const first = txns[0]!.date;
    const last = txns[txns.length - 1]!.date;
    const outside = txns.filter((t) => t.date < period!.from || t.date > period!.to).length;
    if (outside) {
      period = { from: first < period.from ? first : period.from, to: last > period.to ? last : period.to };
      notes.push(`${outside} line(s) fall outside the statement period: the period was widened to ${dayLabelOf(period.from)} – ${dayLabelOf(period.to)}.`);
    }
  }
  if (periodAssumed && period) notes.push(`Statement period not printed: taken as ${dayLabelOf(period.from)} – ${dayLabelOf(period.to)} from the transactions. Correct it if the statement shows other dates.`);

  // ---- Continuous months over the period, so a month with no lines shows as a gap.
  const months: string[] = [];
  if (period) {
    let [y, m] = [+period.from.slice(0, 4), +period.from.slice(5, 7)];
    const last = period.to.slice(0, 7);
    while (`${y}-${pad(m)}` <= last) {
      months.push(`${y}-${pad(m)}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  // ---- Opening balance: as entered, else worked back from the first printed balance.
  let opening: number | null = opts.openingBalance ?? null;
  if (opening == null) {
    const k = inOrder.findIndex((t) => t.balance != null);
    if (k >= 0) opening = r2(inOrder[k]!.balance! - sumMoney(inOrder.slice(0, k + 1).map((t) => t.credit - t.debit)));
  }

  // ---- Every line against its printed balance, in the statement's order.
  const lineIssues: LineIssue[] = [];
  {
    let prev = opening;
    for (const t of inOrder) {
      const expected = prev == null ? null : r2(prev + t.credit - t.debit);
      if (t.balance != null && expected != null && Math.abs(expected - t.balance) >= 0.005) {
        lineIssues.push({ id: t.id, date: t.date, description: t.description, expected, printed: t.balance, difference: r2(t.balance - expected) });
      }
      prev = t.balance != null ? t.balance : expected;
    }
  }

  let carry = opening;
  const figures: MonthFigures[] = months.map((mk) => {
    const list = txns.filter((t) => t.date.startsWith(mk));
    const [y, m] = [+mk.slice(0, 4), +mk.slice(5, 7)];
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstDay = period && mk === period.from.slice(0, 7) ? +period.from.slice(8, 10) : 1;
    const lastDay = period && mk === period.to.slice(0, 7) ? +period.to.slice(8, 10) : daysInMonth;
    const daysCovered = lastDay - firstDay + 1;
    const monthOpening = carry;
    const counted = list.filter((t) => t.credit > 0 && !t.excluded);
    const creditsAll = sumMoney(list.map((t) => t.credit));
    const debits = sumMoney(list.map((t) => t.debit));

    // Each covered day's closing balance: the last line's balance that day, else the day before's.
    let running = monthOpening;
    const daily: number[] = [];
    let unknownDays = 0;
    for (let d = firstDay; d <= lastDay; d++) {
      const iso = `${mk}-${pad(d)}`;
      for (const t of list.filter((x) => x.date === iso)) {
        running = t.balance != null ? t.balance : running != null ? r2(running + t.credit - t.debit) : null;
      }
      if (running != null) daily.push(running);
      else unknownDays += 1;
    }
    const closing = running;
    carry = closing;
    return {
      month: mk,
      label: monthLabelOf(mk),
      credits: sumMoney(counted.map((t) => t.credit)),
      creditsAll,
      debits,
      creditCount: counted.length,
      excludedCredits: sumMoney(list.filter((t) => t.credit > 0 && t.excluded).map((t) => t.credit)),
      returnedCheques: list.filter((t) => t.flags.includes('returned_cheque')).length,
      cashDeposits: sumMoney(list.filter((t) => t.flags.includes('cash_deposit') && t.credit > 0).map((t) => t.credit)),
      salaryCredits: sumMoney(list.filter((t) => t.flags.includes('salary') && !t.excluded).map((t) => t.credit)),
      openingBalance: monthOpening,
      closingBalance: closing,
      avgDailyBalance: daysCovered > 0 && unknownDays === 0 ? r2(sumMoney(daily) / daysCovered) : null,
      minDailyBalance: daily.length ? Math.min(...daily) : null,
      balanceMatches: monthOpening != null && closing != null && list.length ? Math.abs(r2(monthOpening + creditsAll - debits) - closing) < 0.005 : null,
      firstDay,
      lastDay,
      daysCovered,
      daysInMonth,
      partial: daysCovered < daysInMonth,
      inAverage: false,
    };
  });

  // ---- Months used for the averages: full months, the latest `window` of them.
  const full = figures.filter((f) => !f.partial);
  const used = full.length ? (opts.window && opts.window > 0 ? full.slice(-opts.window) : full) : figures;
  used.forEach((f) => (f.inAverage = true));
  const partials = figures.filter((f) => f.partial);
  if (!full.length && figures.length) notes.push('The statement has no full month: the averages use the part months.');
  else if (partials.length) notes.push(`Part month${partials.length > 1 ? 's' : ''} ${partials.map((f) => `${f.label} (${f.daysCovered} of ${f.daysInMonth} days)`).join(', ')} shown but left out of the averages.`);
  if (opts.window && full.length > opts.window) notes.push(`Averages use the latest ${opts.window} full months (${used[0]!.label} – ${used[used.length - 1]!.label}); earlier months are shown only.`);

  const totalCredits = sumMoney(figures.map((f) => f.credits));
  const averageCredits = sumMoney(used.map((f) => f.credits));
  const avgMonthlyCredits = used.length ? r2(averageCredits / used.length) : 0;
  const withAvg = used.filter((f) => f.avgDailyBalance != null);
  const balanceKnown = used.length > 0 && withAvg.length === used.length;
  const avgBalance = withAvg.length ? r2(sumMoney(withAvg.map((f) => f.avgDailyBalance!)) / withAvg.length) : 0;
  const mins = figures.map((f) => f.minDailyBalance).filter((n): n is number => n != null);
  const lowestBalance = mins.length ? Math.min(...mins) : null;
  const sumLast = (n: number) => sumMoney(full.slice(-n).map((f) => f.credits));
  if (used.length && !balanceKnown) notes.push('Some days have no known balance: enter the opening balance (or the balance on each line) for an exact average balance.');

  // ---- Repeating debits: same counterparty, similar amount (±5%), in 3 or more months (loan EMIs, rent, cards).
  // A debit marked as a loan / card payment counts even when it has not repeated yet.
  const groups = new Map<string, Array<{ month: string; amount: number; debt: boolean; reviewed: boolean }>>();
  for (const t of txns.filter((x) => x.debit > 0)) {
    const key = counterparty(t.description);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), { month: t.date.slice(0, 7), amount: t.debit, debt: t.flags.includes('debt_payment'), reviewed: t.flags.includes('reviewed') }]);
  }
  const regularDebits: StatementAnalysis['regularDebits'] = [];
  for (const [key, list] of groups) {
    const marked = list.filter((x) => x.debt);
    const pool = marked.length ? marked : list;
    const median = [...pool].sort((a, b) => a.amount - b.amount)[Math.floor(pool.length / 2)]!.amount;
    const similar = pool.filter((x) => Math.abs(x.amount - median) <= median * 0.05);
    const monthsHit = new Set(similar.map((x) => x.month)).size;
    const debt = marked.length ? true : list.every((x) => x.reviewed) ? false : null;
    if ((monthsHit >= 3 && median >= 500) || debt === true) regularDebits.push({ description: key, amount: median, months: monthsHit, debt });
  }
  regularDebits.sort((a, b) => b.amount - a.amount);

  // ---- Concentration: share of counted credits from the single largest payer.
  const payers = new Map<string, number>();
  for (const t of txns.filter((x) => x.credit > 0 && !x.excluded)) {
    const k = counterparty(t.description) || 'unknown';
    payers.set(k, (payers.get(k) ?? 0) + t.credit);
  }
  const top = [...payers.entries()].sort((a, b) => b[1] - a[1])[0];
  const topPayer = top && totalCredits > 0 ? { name: top[0], share: Math.round((top[1] / totalCredits) * 100) } : null;

  const fx = currency === 'USD' ? USD_PEG : 1;
  const mismatched = figures.filter((f) => f.balanceMatches === false);
  const anyBalance = figures.some((f) => f.balanceMatches != null);
  const returned = figures.reduce((s, f) => s + f.returnedCheques, 0);
  const ownTransfers = txns.filter((t) => t.flags.includes('own_transfer'));
  const gaps = used.filter((f) => f.creditsAll === 0 && f.debits === 0);
  const negative = figures.filter((f) => f.minDailyBalance != null && f.minDailyBalance < 0);
  const endDate = period?.to ?? txns[txns.length - 1]?.date;
  const ageDays = endDate ? Math.round((dayNumber(todayIso) - dayNumber(endDate))) : Infinity;
  const need = opts.window && opts.window > 0 ? opts.window : 6;

  const checks: StatementCheck[] = [
    {
      key: 'balance_match',
      label: 'Every line adds up to the printed balance',
      ok: lineIssues.length === 0 && mismatched.length === 0 && anyBalance,
      detail: lineIssues.length
        ? `${lineIssues.length} line(s) do not add up: ${lineIssues
            .slice(0, 3)
            .map((l) => `${dayLabelOf(l.date)} "${l.description.slice(0, 30)}" — previous balance + credit − debit = ${fmt2(l.expected)}, statement shows ${fmt2(l.printed)}`)
            .join('; ')}. A line may be misread or missing: check it against the original.`
        : mismatched.length
          ? `Opening + credits − debits does not give the closing balance in ${mismatched.map((f) => f.label).join(', ')}.`
          : anyBalance
            ? 'Every line and every month adds up to the fils.'
            : 'No running balance on the statement to check against: enter the opening balance.',
    },
    {
      key: 'returned_cheques',
      label: 'Inward cheque returns',
      ok: returned === 0,
      detail: returned ? `${returned} returned / bounced item(s) found: banks ask for an explanation.` : 'No returned cheques found.',
    },
    {
      key: 'own_transfers',
      label: 'Inter-account transfers excluded',
      ok: ownTransfers.every((t) => t.excluded || t.credit === 0),
      detail: ownTransfers.length ? `${ownTransfers.length} transfer(s) between own accounts found; credits among them are left out of the CTO.` : 'No transfers between own accounts found.',
    },
    {
      key: 'regular_debits',
      label: 'Regular debit check',
      ok: true,
      detail: regularDebits.length
        ? `Repeating debits (count them as liabilities if they are loans): ${regularDebits.slice(0, 5).map((d) => `${d.description} ${d.amount.toLocaleString('en-US')} × ${d.months} months`).join('; ')}.`
        : 'No repeating debits found.',
    },
    {
      key: 'balances',
      label: 'Balances check',
      ok: negative.length === 0,
      detail: negative.length ? `Balance went below zero (overdraft) in ${negative.map((f) => f.label).join(', ')}.` : `Lowest daily balance ${lowestBalance != null ? lowestBalance.toLocaleString('en-US') : '—'} ${currency}.`,
    },
    {
      key: 'concentration',
      label: 'Concentration risk',
      ok: !topPayer || topPayer.share <= 60 || /salary|payroll|wps|راتب/i.test(topPayer.name),
      detail: topPayer ? `Largest payer "${topPayer.name}" gives ${topPayer.share}% of counted credits.` : 'No credits counted.',
    },
    {
      key: 'valid_statement',
      label: `Valid bank statement (${need} full, recent months)`,
      ok: full.length >= need && gaps.length === 0 && ageDays <= 45,
      detail: [
        `${full.length} full month(s) covered${full.length < need ? ` — banks need at least ${need}` : ''}`,
        gaps.length ? `no activity in ${gaps.map((f) => f.label).join(', ')}` : '',
        Number.isFinite(ageDays) ? `statement ends ${endDate ? dayLabelOf(endDate) : ''} (${Math.max(0, ageDays)} day(s) ago)${ageDays > 45 ? ' — ask for a newer statement' : ''}` : '',
      ].filter(Boolean).join('; ') + '.',
    },
  ];

  return {
    months: figures,
    period,
    periodAssumed,
    totalCredits,
    averageCredits,
    averageMonths: used.length,
    avgMonthlyCredits,
    last6Credits: sumLast(6),
    last12Credits: sumLast(12),
    avgBalance,
    balanceKnown,
    lowestBalance,
    openingBalance: opening,
    closingBalance: figures.length ? figures[figures.length - 1]!.closingBalance : opening,
    currency,
    avgMonthlyCreditsAed: r2(avgMonthlyCredits * fx),
    avgBalanceAed: r2(avgBalance * fx),
    regularDebits,
    topPayer,
    lineIssues,
    notes,
    checks,
  };
}
