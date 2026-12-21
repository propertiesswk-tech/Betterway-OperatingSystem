/**
 * Bank statement reading for the CTO (credit turnover) and average balance checks UAE banks ask for.
 *
 * The text comes from a PDF's text layer or from OCR, in any language. Reading does not depend on the
 * words: every transaction line has a date and amounts, and whether an amount is a credit or a debit is
 * decided from the running balance (balance went up = credit). Words are only a fallback and a way to
 * flag returned cheques, transfers between the client's own accounts, loan credits and repeating debits.
 *
 * The figures follow the Betterway "CTO Calculation" and "Average Balance" workbooks:
 *  - CTO per month = sum of the month's counted credits; total and average over the months;
 *  - average balance per month = sum of each day's closing balance ÷ days in the month.
 */

export type TxnFlag =
  | 'returned_cheque'
  | 'own_transfer'
  | 'loan_credit'
  | 'reversal'
  | 'cash_deposit'
  | 'salary'
  | 'uncertain';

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
  return { transactions: txns, openingBalance, currency, accountHint, warnings };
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
  avgDailyBalance: number | null;
  minDailyBalance: number | null;
  balanceMatches: boolean | null;
}

export interface StatementCheck {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface StatementAnalysis {
  months: MonthFigures[];
  totalCredits: number;
  avgMonthlyCredits: number;
  last6Credits: number;
  last12Credits: number;
  avgBalance: number;
  lowestBalance: number | null;
  currency: string;
  /** AED figures (USD statements converted at the CBUAE peg). */
  avgMonthlyCreditsAed: number;
  avgBalanceAed: number;
  regularDebits: Array<{ description: string; amount: number; months: number }>;
  topPayer: { name: string; share: number } | null;
  checks: StatementCheck[];
}

const USD_PEG = 3.6725;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r2 = (n: number) => Math.round(n * 100) / 100;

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

export function analyzeStatement(
  transactions: StatementTxn[],
  opts: { openingBalance?: number | null; currency?: string } = {},
): StatementAnalysis {
  const currency = opts.currency || 'AED';
  const txns = [...transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const monthKeys = Array.from(new Set(txns.map((t) => t.date.slice(0, 7)))).sort();

  // Fill continuous months between first and last, so a missing month shows as a gap.
  const months: string[] = [];
  if (monthKeys.length) {
    let [y, m] = monthKeys[0]!.split('-').map(Number) as [number, number];
    const last = monthKeys[monthKeys.length - 1]!;
    while (`${y}-${pad(m)}` <= last) {
      months.push(`${y}-${pad(m)}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  let carry: number | null = opts.openingBalance ?? null;
  if (carry == null && txns[0]?.balance != null) carry = r2(txns[0].balance - txns[0].credit + txns[0].debit);

  const figures: MonthFigures[] = months.map((mk) => {
    const list = txns.filter((t) => t.date.startsWith(mk));
    const [y, m] = mk.split('-').map(Number) as [number, number];
    const days = new Date(y, m, 0).getDate();
    const opening = carry;
    const counted = list.filter((t) => t.credit > 0 && !t.excluded);
    const creditsAll = r2(list.reduce((s, t) => s + t.credit, 0));
    const debits = r2(list.reduce((s, t) => s + t.debit, 0));

    // Daily closing balance, carried over days without transactions.
    let running = opening;
    const daily: number[] = [];
    for (let d = 1; d <= days; d++) {
      const iso = `${mk}-${pad(d)}`;
      for (const t of list.filter((x) => x.date === iso)) {
        running = t.balance != null ? t.balance : running != null ? r2(running + t.credit - t.debit) : null;
      }
      if (running != null) daily.push(running);
    }
    const closing = running;
    carry = closing;
    const avg = daily.length === days ? r2(daily.reduce((s, n) => s + n, 0) / days) : daily.length ? r2(daily.reduce((s, n) => s + n, 0) / daily.length) : null;
    return {
      month: mk,
      label: `${MONTH_SHORT[m - 1]}'${String(y).slice(2)}`,
      credits: r2(counted.reduce((s, t) => s + t.credit, 0)),
      creditsAll,
      debits,
      creditCount: counted.length,
      excludedCredits: r2(list.filter((t) => t.credit > 0 && t.excluded).reduce((s, t) => s + t.credit, 0)),
      returnedCheques: list.filter((t) => t.flags.includes('returned_cheque')).length,
      cashDeposits: r2(list.filter((t) => t.flags.includes('cash_deposit')).reduce((s, t) => s + t.credit, 0)),
      salaryCredits: r2(list.filter((t) => t.flags.includes('salary') && !t.excluded).reduce((s, t) => s + t.credit, 0)),
      openingBalance: opening,
      closingBalance: closing,
      avgDailyBalance: avg,
      minDailyBalance: daily.length ? Math.min(...daily) : null,
      balanceMatches: opening != null && closing != null && list.length ? Math.abs(r2(opening + creditsAll - debits) - closing) < 1 : null,
    };
  });

  const totalCredits = r2(figures.reduce((s, f) => s + f.credits, 0));
  const avgMonthlyCredits = figures.length ? r2(totalCredits / figures.length) : 0;
  const withAvg = figures.filter((f) => f.avgDailyBalance != null);
  const avgBalance = withAvg.length ? r2(withAvg.reduce((s, f) => s + f.avgDailyBalance!, 0) / withAvg.length) : 0;
  const mins = figures.map((f) => f.minDailyBalance).filter((n): n is number => n != null);
  const lowestBalance = mins.length ? Math.min(...mins) : null;
  const sumLast = (n: number) => r2(figures.slice(-n).reduce((s, f) => s + f.credits, 0));

  // Repeating debits: same counterparty, similar amount (±5%), in 3 or more months (loan EMIs, rent, cards).
  const groups = new Map<string, Array<{ month: string; amount: number }>>();
  for (const t of txns.filter((x) => x.debit > 0)) {
    const key = counterparty(t.description);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), { month: t.date.slice(0, 7), amount: t.debit }]);
  }
  const regularDebits: StatementAnalysis['regularDebits'] = [];
  for (const [key, list] of groups) {
    const median = [...list].sort((a, b) => a.amount - b.amount)[Math.floor(list.length / 2)]!.amount;
    const similar = list.filter((x) => Math.abs(x.amount - median) <= median * 0.05);
    const monthsHit = new Set(similar.map((x) => x.month)).size;
    if (monthsHit >= 3 && median >= 500) regularDebits.push({ description: key, amount: median, months: monthsHit });
  }
  regularDebits.sort((a, b) => b.amount - a.amount);

  // Concentration: share of counted credits from the single largest payer.
  const payers = new Map<string, number>();
  for (const t of txns.filter((x) => x.credit > 0 && !x.excluded)) {
    const k = counterparty(t.description) || 'unknown';
    payers.set(k, (payers.get(k) ?? 0) + t.credit);
  }
  const top = [...payers.entries()].sort((a, b) => b[1] - a[1])[0];
  const topPayer = top && totalCredits > 0 ? { name: top[0], share: Math.round((top[1] / totalCredits) * 100) } : null;

  const fx = currency === 'USD' ? USD_PEG : 1;
  const mismatched = figures.filter((f) => f.balanceMatches === false);
  const returned = figures.reduce((s, f) => s + f.returnedCheques, 0);
  const ownTransfers = txns.filter((t) => t.flags.includes('own_transfer'));
  const gaps = figures.filter((f) => f.creditsAll === 0 && f.debits === 0);
  const negative = figures.filter((f) => f.minDailyBalance != null && f.minDailyBalance < 0);
  const lastDate = txns[txns.length - 1]?.date;
  const ageDays = lastDate ? Math.round((Date.now() - new Date(lastDate).getTime()) / 86_400_000) : Infinity;

  const checks: StatementCheck[] = [
    {
      key: 'balance_match',
      label: 'Opening & closing balance match',
      ok: mismatched.length === 0 && figures.some((f) => f.balanceMatches),
      detail: mismatched.length
        ? `Opening + credits − debits does not give the closing balance in ${mismatched.map((f) => f.label).join(', ')}: a page may be missing or a line misread.`
        : figures.some((f) => f.balanceMatches) ? 'Every month adds up.' : 'No running balance on the statement to check against.',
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
      label: 'Valid bank statement (6 continuous, recent months)',
      ok: figures.length >= 6 && gaps.length === 0 && ageDays <= 45,
      detail: [
        `${figures.length} month(s) covered${figures.length < 6 ? ' — banks need at least 6' : ''}`,
        gaps.length ? `no activity in ${gaps.map((f) => f.label).join(', ')}` : '',
        Number.isFinite(ageDays) ? `last transaction ${ageDays} day(s) ago${ageDays > 45 ? ' — ask for a newer statement' : ''}` : '',
      ].filter(Boolean).join('; ') + '.',
    },
  ];

  return {
    months: figures,
    totalCredits,
    avgMonthlyCredits,
    last6Credits: sumLast(6),
    last12Credits: sumLast(12),
    avgBalance,
    lowestBalance,
    currency,
    avgMonthlyCreditsAed: r2(avgMonthlyCredits * fx),
    avgBalanceAed: r2(avgBalance * fx),
    regularDebits,
    topPayer,
    checks,
  };
}
