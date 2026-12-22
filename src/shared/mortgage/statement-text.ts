/**
 * Reading dates, numbers and the statement period out of printed text, in the scripts and month names clients'
 * statements use. Shared by the statement reader (`statement-layout.ts`) and the analysis (`statement-analysis.ts`).
 */

/** The dates the statement covers (YYYY-MM-DD, both days included). */
export interface StatementPeriod {
  from: string;
  to: string;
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

export const MONTHS: Record<string, number> = {};
[
  ['jan', 'january', 'janv', 'janvier', 'يناير', 'كانون الثاني', 'januar', 'jänner', 'enero', 'ene', 'ocak', 'oca', 'janeiro', 'gennaio', 'gen', 'января', 'январь', 'янв', 'जनवरी', 'जन', 'জানুয়ারি', 'ژانویه', 'جنوری'],
  ['feb', 'february', 'févr', 'fevr', 'février', 'فبراير', 'شباط', 'febrero', 'şubat', 'şub', 'februar', 'fevereiro', 'fev', 'febbraio', 'февраля', 'февраль', 'фев', 'फरवरी', 'फ़रवरी', 'ফেব্রুয়ারি', 'فوریه', 'فروری'],
  ['mar', 'march', 'mars', 'مارس', 'آذار', 'marzo', 'mart', 'märz', 'mär', 'mrz', 'março', 'марта', 'март', 'мар', 'मार्च', 'মার্চ', 'مارچ'],
  ['apr', 'april', 'avr', 'avril', 'أبريل', 'ابريل', 'إبريل', 'نيسان', 'abril', 'abr', 'nisan', 'nis', 'aprile', 'апреля', 'апрель', 'апр', 'अप्रैल', 'এপ্রিল', 'آوریل', 'اپریل'],
  ['may', 'mai', 'مايو', 'أيار', 'mayo', 'mayıs', 'maio', 'maggio', 'mag', 'мая', 'май', 'मई', 'মে', 'مه', 'مئی'],
  ['jun', 'june', 'juin', 'يونيو', 'حزيران', 'junio', 'haziran', 'haz', 'juni', 'junho', 'giugno', 'giu', 'июня', 'июнь', 'июн', 'जून', 'জুন', 'ژوئن', 'جون'],
  ['jul', 'july', 'juil', 'juillet', 'يوليو', 'تموز', 'julio', 'temmuz', 'tem', 'juli', 'julho', 'luglio', 'lug', 'июля', 'июль', 'июл', 'जुलाई', 'জুলাই', 'ژوئیه', 'جولائی'],
  ['aug', 'august', 'août', 'aout', 'أغسطس', 'اغسطس', 'آب', 'agosto', 'ago', 'ağustos', 'ağu', 'августа', 'август', 'авг', 'अगस्त', 'আগস্ট', 'اوت', 'اگست'],
  ['sep', 'sept', 'september', 'septembre', 'سبتمبر', 'أيلول', 'septiembre', 'eylül', 'eyl', 'setembro', 'set', 'settembre', 'сентября', 'сентябрь', 'сен', 'सितंबर', 'सितम्बर', 'সেপ্টেম্বর', 'سپتامبر', 'ستمبر'],
  ['oct', 'october', 'octobre', 'أكتوبر', 'اكتوبر', 'تشرين الأول', 'octubre', 'ekim', 'eki', 'oktober', 'okt', 'outubro', 'out', 'ottobre', 'ott', 'октября', 'октябрь', 'окт', 'अक्टूबर', 'অক্টোবর', 'اکتبر', 'اکتوبر'],
  ['nov', 'november', 'novembre', 'نوفمبر', 'تشرين الثاني', 'noviembre', 'kasım', 'kas', 'novembro', 'ноября', 'ноябрь', 'ноя', 'नवंबर', 'नवम्बर', 'নভেম্বর', 'نوامبر', 'نومبر'],
  ['dec', 'december', 'déc', 'dec.', 'décembre', 'ديسمبر', 'كانون الأول', 'diciembre', 'dic', 'aralık', 'ara', 'dezember', 'dez', 'dezembro', 'dicembre', 'декабря', 'декабрь', 'дек', 'दिसंबर', 'दिसम्बर', 'ডিসেম্বর', 'دسامبر', 'دسمبر'],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));
export const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

/** Turkish capital İ lower-cases to two characters; the plain form is looked up too. */
export const monthOf = (name: string): number => MONTHS[name.toLowerCase()] ?? MONTHS[name.toLowerCase().replace(/i\u0307/g, 'i')] ?? 0;

export const pad = (n: number) => String(n).padStart(2, '0');
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);
export const validDate = (y: number, m: number, d: number) =>
  y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();

/** First date on the line, as YYYY-MM-DD, and the text it was found in. Day-first like UAE banks. */
export function findDate(line: string, monthFirst = false): { iso: string; match: string } | null {
  const cjk = line.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/);
  if (cjk && validDate(+cjk[1]!, +cjk[2]!, +cjk[3]!)) return { iso: `${cjk[1]}-${pad(+cjk[2]!)}-${pad(+cjk[3]!)}`, match: cjk[0] };
  const compact = line.trim().match(/^(20\d{2})(\d{2})(\d{2})$/);
  if (compact && validDate(+compact[1]!, +compact[2]!, +compact[3]!)) return { iso: `${compact[1]}-${compact[2]}-${compact[3]}`, match: compact[0] };
  const iso = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso && validDate(+iso[1]!, +iso[2]!, +iso[3]!)) return { iso: `${iso[1]}-${pad(+iso[2]!)}-${pad(+iso[3]!)}`, match: iso[0] };
  const dmy = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmy) {
    let d = +dmy[1]!, m = +dmy[2]!;
    const y = fullYear(+dmy[3]!);
    if ((m > 12 || monthFirst) && d <= 12) [d, m] = [m, d];
    if (validDate(y, m, d)) return { iso: `${y}-${pad(m)}-${pad(d)}`, match: dmy[0] };
  }
  const named = line.match(new RegExp(`(\\d{1,2})[\\s\\-/.]*(?:de\\s+)?(${MONTH_ALT})[\\s\\-/.,']*(?:del?\\s+)?(\\d{2,4})(?!\\d)`, 'iu'));
  if (named) {
    const m = monthOf(named[2]!);
    const y = fullYear(+named[3]!);
    if (validDate(y, m, +named[1]!)) return { iso: `${y}-${pad(m)}-${pad(+named[1]!)}`, match: named[0] };
  }
  const named2 = line.match(new RegExp(`(${MONTH_ALT})[\\s\\-/.]*(\\d{1,2})(?:st|nd|rd|th)?[\\s,]+(\\d{4})`, 'iu'));
  if (named2) {
    const m = monthOf(named2[1]!);
    if (validDate(+named2[3]!, m, +named2[2]!)) return { iso: `${named2[3]}-${pad(m)}-${pad(+named2[2]!)}`, match: named2[0] };
  }
  return null;
}

export interface AmountToken {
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

export const DAY_MS = 86_400_000;
export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && validDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
export const dayNumber = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;
export const monthEnd = (mk: string) => `${mk}-${pad(new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate())}`;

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
