/**
 * Does the client's bank statement match the case?
 *
 * After a statement is read (statement-analysis.ts), it is compared with what the client declared on the
 * enquiry and the case (income, employer, salary bank, EMIs, card limits, loan) and with what UAE banks ask
 * of a statement: enough recent months, the account in the client's name, salary every month at the
 * declared amount from the same employer (or, self-employed, turnover that supports the declared income),
 * debts within the 50% DBR cap with the new loan at the stress rate, no returned cheques, explained cash
 * and one-off credits, and own funds for the down payment.
 *
 * Every check says what was required, what the statements show and whether it passes. Things a person
 * should look at (a name not printed on a pasted statement, a large credit) are "check", not "fail".
 */
import { analyzeStatement, counterparty, fxRateOf, sumMoney, type StatementAnalysis, type StatementPeriod, type StatementTxn } from './statement-analysis';
import { UAE_BANKS } from './banks';
import { calculateAssessedMonthlyIncome, calculateDldClosingCosts, calculateMonthlyEmi, type CbuaeBorrowerProfile, type CbuaeResidency } from './cbuae-math';

/** What the case needs the statements to show: from the case and the enquiry it came from. */
export interface StatementRequirements {
  clientName: string;
  coBorrowerName: string;
  /** salaried | self_employed_full | self_employed_low_doc | non_resident_salaried | non_resident_self_employed */
  employmentProfile: string;
  residency: string;
  /** Monthly income the client declared (AED); null when not given. */
  declaredIncomeAed: number | null;
  employerName: string;
  salaryBank: string;
  /** Monthly loan EMIs the client declared (AED); null when not given. */
  declaredEmisAed: number | null;
  creditCardLimitsAed: number;
  propertyValueAed: number;
  loanAmountAed: number;
  tenorYears: number;
  /** Offered rate on the case; null uses the panel default (3.99%, non-resident 4.99%). */
  ratePct: number | null;
  transactionType: string;
  downPaymentAvailableAed: number | null;
}

export interface StatementForMatch {
  label: string;
  bankName: string;
  transactions: StatementTxn[];
  openingBalance: number | null;
  currency: string;
  /** Dirhams for one unit of the currency, as entered; pegged currencies need none. */
  fxRate?: number | null;
  /** Whose name the statement text shows (statementHolder); null when the text is not available. */
  holder: StatementHolder | null;
  /** The dates the statement covers; assumed from the transactions when not given. */
  period?: StatementPeriod | null;
}

export type StatementHolder = 'client' | 'co_borrower' | 'not_found';
export type RequirementStatus = 'pass' | 'check' | 'fail';

export interface RequirementCheck {
  key: string;
  label: string;
  /** What the case or the bank requires. */
  required: string;
  /** What the statements show. */
  found: string;
  status: RequirementStatus;
  /** What to do about it, when it does not pass. */
  action?: string;
}

export interface SalaryMonth {
  month: string;
  label: string;
  amount: number;
  payer: string;
  day: number | null;
  /** The statement ends before this month's salary was due. */
  notYetDue?: boolean;
  /** The statement covers only part of this month: shown, not in the average. */
  partial?: boolean;
  /** The salary for this month arrived at the end of the month before or the start of the next. */
  shiftedFrom?: string;
}

export interface RequirementMatch {
  checks: RequirementCheck[];
  passed: number;
  toCheck: number;
  failed: number;
  isSelfEmployed: boolean;
  monthsRequired: number;
  salaryByMonth: SalaryMonth[];
  averageSalaryAed: number | null;
  /** Monthly income the statements support (salary average, or turnover × margin when self-employed). */
  statementIncomeAed: number | null;
  /** Income the DBR test used. */
  incomeUsedAed: number | null;
  dbrPct: number | null;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const aed = (n: number) => `AED ${Math.round(n).toLocaleString('en-US')}`;
const pct = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('en-US')}%`;
const monthLabel = (mk: string) => `${MONTH_SHORT[Number(mk.slice(5, 7)) - 1]}'${mk.slice(2, 4)}`;
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

const PERSON_STOP = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'bin', 'bint', 'binti', 'ibn', 'al', 'el', 'abu', 'abd', 'and']);
const COMPANY_STOP = new Set([
  'llc', 'fze', 'fzco', 'fzc', 'fzllc', 'dmcc', 'company', 'trading', 'the', 'and', 'est', 'establishment', 'group', 'international',
  'services', 'service', 'general', 'ltd', 'limited', 'pjsc', 'psc', 'uae', 'dubai', 'abu', 'dhabi', 'sharjah', 'branch', 'for', 'holding',
  'holdings', 'solutions', 'contracting', 'technical', 'middle', 'east',
]);
/** Generic words in salary narrations: not part of who paid. */
const PAYER_STOP = new Set([
  'salary', 'sal', 'payroll', 'wps', 'transfer', 'payment', 'monthly', 'month', 'credit', 'inward', 'remittance', 'ipp', 'fts', 'neft', 'for', 'the', 'of',
  ...MONTH_SHORT.map((m) => m.toLowerCase()),
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'sept',
]);

function tokens(s: string, stop: Set<string>, min = 3): string[] {
  return fold(s)
    .split(/[^a-z0-9\u0600-\u06ff]+/)
    .filter((t) => t.length >= min && !stop.has(t) && !/^\d+$/.test(t));
}

/**
 * Whose name the statement shows: the main applicant's, a co-applicant's, or neither (first and last name
 * both present). coBorrowerName may list several co-applicants separated by commas.
 */
export function statementHolder(text: string, clientName: string, coBorrowerName = ''): StatementHolder {
  const hay = fold(text);
  const found = (name: string) => {
    const t = tokens(name, PERSON_STOP);
    if (!t.length) return false;
    const need = t.length >= 2 ? [t[0]!, t[t.length - 1]!] : t;
    return need.every((x) => hay.includes(x));
  };
  if (found(clientName)) return 'client';
  if (coBorrowerName.split(',').some((name) => found(name))) return 'co_borrower';
  return 'not_found';
}

/** The panel bank a typed name refers to ("ENBD", "Emirates NBD", "emirates nbd bank"), or null. */
function panelBankId(name: string): string | null {
  const f = fold(name).replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  if (!f) return null;
  const words = f.split(' ');
  for (const b of UAE_BANKS) {
    const short = fold(b.short);
    const full = fold(b.name).replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
    if (words.includes(short) || f.includes(full) || (f.length >= 4 && full.startsWith(f))) return b.id;
  }
  return null;
}

function sameBank(a: string, b: string): boolean {
  const ia = panelBankId(a);
  const ib = panelBankId(b);
  if (ia && ib) return ia === ib;
  const ta = tokens(a, new Set(['bank', 'the', 'of', 'pjsc', 'uae', 'psc']), 3);
  return ta.length > 0 && ta.some((t) => fold(b).includes(t));
}

function samePayer(a: string, b: string): boolean {
  const ta = tokens(a, PAYER_STOP, 3);
  const tb = tokens(b, PAYER_STOP, 3);
  if (!ta.length || !tb.length) return true;
  return ta.some((t) => tb.includes(t));
}

interface Line {
  id: string;
  date: string;
  month: string;
  day: number;
  description: string;
  lower: string;
  payer: string;
  credit: number;
  debit: number;
  flags: string[];
  excluded: boolean;
  stmt: number;
}

const LOAN_WORDS = /\b(loan|emi|instal|installment|instalment|finance|financing|murabaha|ijara|mortgage|auto|car|card|cc)\b|قرض|تمويل|قسط/i;
const PURCHASE_TYPES = /purchase/i;

export function matchStatementRequirements(
  statements: StatementForMatch[],
  req: StatementRequirements,
  opts: { today?: Date } = {},
): RequirementMatch {
  const profile = req.employmentProfile || 'salaried';
  const isSelfEmployed = /self_employed/.test(profile);
  const isNonResident = /^non_resident/.test(profile) || req.residency === 'non_resident';
  const monthsRequired = isSelfEmployed ? 12 : 6;
  const today = opts.today ?? new Date();
  const checks: RequirementCheck[] = [];
  const add = (c: RequirementCheck) => checks.push(c);

  const analyses: StatementAnalysis[] = statements.map((s) =>
    analyzeStatement(s.transactions, { openingBalance: s.openingBalance, currency: s.currency, fxRate: s.fxRate, period: s.period ?? null, window: monthsRequired, today }),
  );
  const fxOf = (i: number) => fxRateOf(statements[i]!.currency, statements[i]!.fxRate) ?? 0;
  const lines: Line[] = statements.flatMap((s, i) =>
    s.transactions.filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date)).map((t) => ({
      date: t.date,
      month: t.date.slice(0, 7),
      day: Number(t.date.slice(8, 10)),
      description: t.description,
      lower: fold(t.descriptionEn ? `${t.description} ${t.descriptionEn}` : t.description),
      payer: counterparty(t.descriptionEn || t.description),
      credit: t.credit * fxOf(i),
      debit: t.debit * fxOf(i),
      flags: t.flags,
      excluded: t.excluded,
      stmt: i,
      id: t.id,
    })),
  );
  const counted = lines.filter((l) => l.credit > 0 && !l.excluded);
  // Months any statement covers in full: the salary is looked for in the latest of these. A part month after
  // them (the statement ends mid-month) is shown too, its salary not yet due when the statement ends first.
  const fullMonths = Array.from(new Set(analyses.flatMap((a) => a.months.filter((m) => !m.partial).map((m) => m.month)))).sort();
  const anyMonths = Array.from(new Set(analyses.flatMap((a) => a.months.map((m) => m.month)))).sort();
  const period = (fullMonths.length ? fullMonths : anyMonths).slice(-monthsRequired);
  const trailing = anyMonths.filter((mk) => period.length && mk > period[period.length - 1]!);
  // Where the statements end: the latest period end (the last line when no period is known).
  const lastDate = analyses.reduce((m, a) => (a.period && a.period.to > m ? a.period.to : m), lines.reduce((m, l) => (l.date > m ? l.date : m), ''));

  // ---- The account is the client's
  if (statements.length) {
    const missing = statements.filter((s) => s.holder !== 'client' && s.holder !== 'co_borrower');
    const co = statements.filter((s) => s.holder === 'co_borrower');
    add({
      key: 'account_holder',
      label: "Account in the client's name",
      required: [req.clientName, req.coBorrowerName].filter(Boolean).join(' or ') || 'The main applicant',
      found: missing.length
        ? `Name not found on ${missing.map((s) => s.label).join(', ')}`
        : co.length
          ? `Client's name on ${statements.length - co.length}, a co-applicant's on ${co.map((s) => s.label).join(', ')}`
          : `Client's name on ${statements.length === 1 ? 'the statement' : `all ${statements.length} statements`}`,
      status: missing.length ? 'check' : 'pass',
      action: missing.length ? "Check the account holder on the original: banks only count the applicant's own (or a joint) account." : undefined,
    });
  }

  // ---- Nothing counted twice: the same statement added twice, or money moved between the client's accounts.
  if (statements.length > 1) {
    const names = statements.map((st, i) => (statements.filter((o) => o.label === st.label).length > 1 ? `${st.label} #${i + 1}` : st.label));
    const keyOf = (t: StatementTxn) => `${t.date}|${t.credit}|${t.debit}|${t.balance ?? ''}`;
    const sets = statements.map((st) => new Set(st.transactions.map(keyOf)));
    const dups: string[] = [];
    for (let i = 0; i < statements.length; i++) {
      for (let j = i + 1; j < statements.length; j++) {
        const small = Math.min(sets[i]!.size, sets[j]!.size);
        let shared = 0;
        for (const k of sets[i]!) if (sets[j]!.has(k)) shared += 1;
        if (small && shared >= 3 && shared / small >= 0.5) dups.push(`${names[i]} and ${names[j]} share ${shared} lines`);
      }
    }
    add({
      key: 'duplicate_statements',
      label: 'No statement counted twice',
      required: 'Each account and month added once',
      found: dups.length ? dups.join('; ') : `${statements.length} statements, no repeated lines`,
      status: dups.length ? 'fail' : 'pass',
      action: dups.length ? 'Remove the repeated statement (or its overlapping months): its credits are counted twice in the combined CTO.' : undefined,
    });

    const debitsByAmount = new Map<number, Line[]>();
    for (const l of lines) if (l.debit > 0) debitsByAmount.set(Math.round(l.debit * 100), [...(debitsByAmount.get(Math.round(l.debit * 100)) ?? []), l]);
    const moves: string[] = [];
    for (const c of counted) {
      if (c.credit < 1000) continue;
      const out = (debitsByAmount.get(Math.round(c.credit * 100)) ?? []).find((d) => d.stmt !== c.stmt && Math.abs(dayNum(d.date) - dayNum(c.date)) <= 3);
      if (out) moves.push(`${aed(c.credit)} out of ${names[out.stmt]} on ${dayLabel(out.date)}, into ${names[c.stmt]} on ${dayLabel(c.date)}`);
    }
    add({
      key: 'transfers_between_accounts',
      label: "Transfers between the client's accounts left out",
      required: 'Money moved between the statements added is not counted as turnover',
      found: moves.length ? `${moves.length} still counted: ${moves.slice(0, 3).join('; ')}` : 'None found',
      status: moves.length ? 'check' : 'pass',
      action: moves.length ? "If both are the client's accounts, set the credit's type to Own transfer so it is not counted twice." : undefined,
    });
  }

  // ---- Enough months, and recent
  const fullCount = (a: StatementAnalysis) => a.months.filter((m) => !m.partial).length;
  const best = analyses.reduce<{ i: number; n: number }>((b, a, i) => (b.i < 0 || fullCount(a) > b.n ? { i, n: fullCount(a) } : b), { i: -1, n: 0 });
  if (best.i >= 0 && analyses[best.i]!.months.length) {
    const a = analyses[best.i]!;
    const full = a.months.filter((m) => !m.partial);
    const parts = a.months.filter((m) => m.partial);
    const quiet = full.slice(-monthsRequired).filter((m) => m.creditsAll === 0 && m.debits === 0);
    add({
      key: 'months_covered',
      label: 'Months covered',
      required: `${monthsRequired} full continuous months (${isSelfEmployed ? 'self-employed' : 'salaried'})`,
      found: `${statements[best.i]!.label}: ${full.length ? `${full[0]!.label} – ${full[full.length - 1]!.label} (${full.length} full month${full.length === 1 ? '' : 's'})` : 'no full month'}${parts.length ? `; part month${parts.length > 1 ? 's' : ''} ${parts.map((m) => `${m.label} ${m.daysCovered}/${m.daysInMonth} days`).join(', ')}` : ''}${quiet.length ? `; no activity in ${quiet.map((m) => m.label).join(', ')}` : ''}`,
      status: full.length < monthsRequired ? 'fail' : quiet.length ? 'check' : 'pass',
      action:
        full.length < monthsRequired
          ? `Ask for ${monthsRequired - full.length} more full month(s) of statements${parts.length ? ' (part months do not count)' : ''}. If the statement covers more than shown, correct its period.`
          : quiet.length
            ? 'A month with no activity can mean a missing page: check the original.'
            : undefined,
    });
  }
  if (lastDate) {
    const age = Math.floor((today.getTime() - new Date(`${lastDate}T12:00:00Z`).getTime()) / 86_400_000);
    add({
      key: 'statement_recent',
      label: 'Statement is recent',
      required: 'Statement ends within 30 days',
      found: `${dayLabel(lastDate)} (${Math.max(0, age)} day${age === 1 ? '' : 's'} ago)`,
      status: age <= 30 ? 'pass' : age <= 45 ? 'check' : 'fail',
      action: age > 30 ? 'Ask the client for an updated statement before submitting.' : undefined,
    });
  }

  // ---- Salary (salaried) or turnover (self-employed)
  let salaryByMonth: SalaryMonth[] = [];
  let averageSalaryAed: number | null = null;
  let statementIncomeAed: number | null = null;
  const declared = req.declaredIncomeAed && req.declaredIncomeAed > 0 ? req.declaredIncomeAed : null;

  if (!isSelfEmployed && lines.length) {
    const employerTokens = tokens(req.employerName, COMPANY_STOP, 3);
    // A line the analyst typed as salary is salary; one they typed as something else is not, whatever it says.
    let salary = counted.filter(
      (l) =>
        l.credit >= 500 &&
        (l.flags.includes('salary') || (!l.flags.includes('reviewed') && employerTokens.length > 0 && employerTokens.some((t) => l.lower.includes(t)))),
    );
    let foundBy = 'salary narration';
    if (!salary.length) {
      // No narration says salary: the largest credit from one payer that repeats most months, at a similar amount.
      const groups = new Map<string, Line[]>();
      for (const l of counted.filter((x) => !x.flags.includes('reviewed'))) groups.set(l.payer, [...(groups.get(l.payer) ?? []), l]);
      let pick: Line[] = [];
      let pickMedian = 0;
      for (const list of groups.values()) {
        const median = [...list].sort((x, y) => x.credit - y.credit)[Math.floor(list.length / 2)]!.credit;
        const similar = list.filter((l) => Math.abs(l.credit - median) <= median * 0.2);
        const monthsHit = new Set(similar.map((l) => l.month)).size;
        if (median >= 1000 && monthsHit >= Math.max(3, Math.ceil(period.length * 0.6)) && median > pickMedian) {
          pick = similar;
          pickMedian = median;
        }
      }
      salary = pick;
      foundBy = 'a credit that repeats every month';
    }
    const salaryDays = salary.map((l) => l.day).sort((x, y) => x - y);
    const usualDay = salaryDays.length ? salaryDays[Math.floor(salaryDays.length / 2)]! : 28;
    const salaryMedian = salary.length ? [...salary].sort((x, y) => x.credit - y.credit)[Math.floor(salary.length / 2)]!.credit : 0;
    const byMonth = new Map<string, Line[]>(anyMonths.map((mk) => [mk, salary.filter((l) => l.month === mk)]));
    // A salary paid a few days early or late lands in the month before or after: two in one month, none in
    // the other. It is moved to the month it is for, so neither month looks wrong.
    const shifted = new Map<string, string>();
    anyMonths.forEach((mk, i) => {
      if (byMonth.get(mk)!.length || !period.includes(mk)) return;
      for (const j of [i - 1, i + 1]) {
        const other = anyMonths[j];
        const list = other ? byMonth.get(other)! : [];
        if (list.length < 2) continue;
        const near = [...list].sort((x, y) => (j < i ? y.date.localeCompare(x.date) : x.date.localeCompare(y.date)))[0]!;
        const dim = new Date(+other!.slice(0, 4), +other!.slice(5, 7), 0).getDate();
        if (Math.abs(near.credit - salaryMedian) > salaryMedian * 0.2 || (j < i ? near.day < dim - 6 : near.day > 7)) continue;
        byMonth.set(other!, list.filter((l) => l !== near));
        byMonth.set(mk, [near]);
        shifted.set(mk, near.date);
        break;
      }
    });
    const endMonth = lastDate.slice(0, 7);
    const endDay = Number(lastDate.slice(8, 10));
    salaryByMonth = [...period, ...trailing].map((mk) => {
      const list = byMonth.get(mk) ?? [];
      const top = [...list].sort((x, y) => y.credit - x.credit)[0];
      const amount = sumMoney(list.map((l) => l.credit));
      const notYetDue = !list.length && mk === endMonth && endDay < usualDay;
      const partial = trailing.includes(mk);
      return {
        month: mk,
        label: monthLabel(mk),
        amount,
        payer: top?.payer ?? '',
        day: top?.day ?? null,
        ...(notYetDue ? { notYetDue } : {}),
        ...(partial ? { partial } : {}),
        ...(shifted.has(mk) ? { shiftedFrom: shifted.get(mk)! } : {}),
      };
    });
    const due = salaryByMonth.filter((m) => !m.notYetDue);
    const paid = due.filter((m) => m.amount > 0);
    const missing = due.filter((m) => m.amount <= 0);
    // The average uses the full months; a part month's salary only shows that it arrived.
    const paidFull = paid.filter((m) => !m.partial);
    const avgOf = paidFull.length ? paidFull : paid;
    averageSalaryAed = avgOf.length ? r2(sumMoney(avgOf.map((m) => m.amount)) / avgOf.length) : null;
    statementIncomeAed = averageSalaryAed;
    const shiftNote = [...shifted.entries()].map(([mk, d]) => `${monthLabel(mk)} salary paid on ${dayLabel(d)}`).join('; ');

    add({
      key: 'salary_each_month',
      label: 'Salary every month',
      required: `Salary credited in each of the last ${due.length || monthsRequired} months`,
      found: !salary.length
        ? 'No salary credit found'
        : `${paid.length} of ${due.length} months (found by ${foundBy})${missing.length ? `; none in ${missing.map((m) => m.label).join(', ')}` : ''}${salaryByMonth.some((m) => m.notYetDue) ? `; ${salaryByMonth.find((m) => m.notYetDue)!.label} not yet due` : ''}${shiftNote ? `; ${shiftNote}` : ''}`,
      status: !salary.length || missing.length >= 2 ? 'fail' : missing.length === 1 ? 'check' : 'pass',
      action: !salary.length
        ? 'Check this is the salary account. If the salary arrives under another name, enter the employer above so it is recognised.'
        : missing.length
          ? 'Ask why the salary is missing (unpaid leave, new job, paid to another account) and get the other account if needed.'
          : undefined,
    });

    if (averageSalaryAed != null) {
      const ratio = declared ? averageSalaryAed / declared : null;
      add({
        key: 'salary_amount',
        label: 'Salary matches the declared income',
        required: declared ? `Declared ${aed(declared)} / month` : 'Declared monthly income',
        found: `Average salary credit ${aed(averageSalaryAed)} / month${ratio != null ? ` (${ratio >= 1 ? '+' : '−'}${pct(Math.abs(ratio - 1) * 100)})` : ''}`,
        status: ratio == null ? 'check' : ratio >= 0.9 ? 'pass' : ratio >= 0.75 ? 'check' : 'fail',
        action:
          ratio == null
            ? 'Enter the monthly income the client declared (enquiry or case) to compare.'
            : ratio < 0.9
              ? `Credits are ${aed(declared! - averageSalaryAed)} a month below the declared income. Salary credits are after deductions; check the salary certificate and the payslips, and lower the income on the case if the certificate does not explain it.`
              : undefined,
      });

      const payers = paid.map((m) => m.payer);
      const change = paid.findIndex((m, i) => i > 0 && !samePayer(payers[0]!, m.payer));
      const low = paid.reduce<SalaryMonth | null>((lo, m) => (!lo || m.amount < lo.amount ? m : lo), null);
      const drop = low && averageSalaryAed > 0 ? 1 - low.amount / averageSalaryAed : 0;
      add({
        key: 'salary_stable',
        label: 'Same employer, steady salary',
        required: 'One employer for the whole period; no big drop',
        found:
          change > 0
            ? `Payer changed in ${paid[change]!.label} ("${paid[change - 1]!.payer}" → "${paid[change]!.payer}")`
            : drop > 0.2 && low
              ? `Same payer; ${low.label} was ${aed(low.amount)}, ${pct(drop * 100)} below the average`
              : `Same payer every month${low ? `; lowest ${aed(low.amount)} (${low.label})` : ''}`,
        status: change > 0 || drop > 0.2 ? 'check' : 'pass',
        action:
          change > 0
            ? 'A new employer usually needs the probation finished (often 6 months of service): check the joining date on the salary certificate.'
            : drop > 0.2
              ? 'Ask why the salary dropped that month (unpaid leave, deduction, part payment).'
              : undefined,
      });

      if (employerTokens.length) {
        const paidMonths = new Set(paid.map((m) => m.month));
        const shown = salary.filter((l) => paidMonths.has(l.month) && employerTokens.some((t) => l.lower.includes(t)));
        add({
          key: 'employer_on_salary',
          label: 'Employer shown on the salary credits',
          required: `Salary from "${req.employerName}"`,
          found: shown.length
            ? `Shown on ${new Set(shown.map((l) => l.month)).size} of ${paid.length} months`
            : `Not shown: the salary narration reads "${salary[0]?.description.slice(0, 60) ?? ''}"`,
          status: shown.length ? 'pass' : 'check',
          action: shown.length ? undefined : 'Banks match the payer on the statement with the salary certificate: check they are the same company.',
        });
      }
    }

    if (req.salaryBank.trim()) {
      const named = statements.filter((s) => s.bankName.trim());
      const match = named.find((s) => sameBank(req.salaryBank, s.bankName));
      add({
        key: 'salary_bank',
        label: 'Salary account statement',
        required: `Salary account at ${req.salaryBank}`,
        found: match ? `${match.bankName} statement added` : named.length ? `Statements from ${named.map((s) => s.bankName).join(', ')}` : 'Bank name not entered on the statements',
        status: match ? 'pass' : 'check',
        action: match ? undefined : `Add the ${req.salaryBank} statement, or enter the bank name on the statement already added.`,
      });
    }
  }

  if (isSelfEmployed && analyses.length) {
    const cto = sumMoney(analyses.map((a) => a.avgMonthlyCreditsAed));
    const lowDoc = profile === 'self_employed_low_doc';
    const assessed = calculateAssessedMonthlyIncome({
      residency: (isNonResident ? 'non_resident' : req.residency === 'uae_national' ? 'uae_national' : 'expat_resident') as CbuaeResidency,
      borrowerProfile: profile as CbuaeBorrowerProfile,
      monthlyIncomeAed: 0,
      selfEmployedMethod: lowDoc ? 'bank_credits_low_doc' : 'turnover_12m',
      annualCompanyTurnover12mAed: cto * 12,
      avgMonthlyBankCreditsAed: cto,
      industryMarginPct: 12,
      lowDocRecognitionPct: 25,
      creditsBelongToCompany: false,
    });
    statementIncomeAed = assessed.assessedMonthlyIncomeAed;
    const ratio = declared ? statementIncomeAed / declared : null;
    add({
      key: 'turnover_supports_income',
      label: 'Turnover supports the declared income',
      required: declared ? `Declared ${aed(declared)} / month` : 'Declared monthly income',
      found: `Average monthly CTO ${aed(cto)} → ${aed(statementIncomeAed)} / month (${lowDoc ? '25% of credits, low-doc' : '12% margin, turnover method'}${assessed.isNonResident ? ', after non-resident haircut' : ''})`,
      status: ratio == null ? 'check' : ratio >= 1 ? 'pass' : ratio >= 0.85 ? 'check' : 'fail',
      action:
        ratio == null
          ? 'Enter the monthly income the client declared (enquiry or case) to compare.'
          : ratio < 1
            ? `The statements support ${aed(statementIncomeAed)} a month. Use audited accounts if they show more, add the other business account, or lower the income on the case.`
            : undefined,
    });
    const months = analyses[best.i]?.months.filter((m) => m.inAverage) ?? [];
    const avg = months.length ? sumMoney(months.map((m) => m.credits)) / months.length : 0;
    const weak = months.filter((m) => avg > 0 && m.credits < avg * 0.5);
    add({
      key: 'turnover_steady',
      label: 'Steady turnover',
      required: 'No month below half the average CTO',
      found: weak.length ? `Low in ${weak.map((m) => `${m.label} (${aed(m.credits)})`).join(', ')}` : `Every month within range of the ${aed(avg)} average`,
      status: weak.length >= 3 ? 'fail' : weak.length ? 'check' : 'pass',
      action: weak.length ? 'Ask what happened in the weak months (seasonal business, a delayed client payment, another account).' : undefined,
    });
  }

  // ---- Existing debts and the DBR with the new loan
  const regular = analyses.flatMap((a, i) => a.regularDebits.map((d) => ({ ...d, amount: d.amount * fxOf(i) })));
  // A repeating debit the analyst typed as a loan / card payment is a debt; one typed as anything else is not;
  // otherwise its words decide.
  const isDebt = (d: { description: string; debt: boolean | null }) => d.debt === true || (d.debt == null && LOAN_WORDS.test(d.description));
  const loanLike = regular.filter(isDebt);
  const other = regular.filter((d) => !isDebt(d));
  const loanLikeTotal = sumMoney(loanLike.map((d) => d.amount));
  const declaredEmis = req.declaredEmisAed;
  if (lines.length) {
    const over = loanLikeTotal - (declaredEmis ?? 0);
    add({
      key: 'existing_debts',
      label: 'Debts match what was declared',
      required: declaredEmis != null ? `Declared EMIs ${aed(declaredEmis)} / month` : 'Declared EMIs (none entered)',
      found: loanLike.length
        ? `Loan-like repeating debits ${aed(loanLikeTotal)} / month: ${loanLike.slice(0, 4).map((d) => `${d.description} ${aed(d.amount)}`).join('; ')}`
        : `No repeating loan payments${other.length ? ` (other repeating debits: ${other.slice(0, 3).map((d) => `${d.description} ${aed(d.amount)}`).join('; ')})` : ''}`,
      status: over > Math.max(500, (declaredEmis ?? 0) * 0.1) ? 'check' : 'pass',
      action: over > Math.max(500, (declaredEmis ?? 0) * 0.1) ? `About ${aed(over)} a month more than declared: ask whether it is a loan or card the bank will count, and update the liabilities.` : undefined,
    });
    const newLoans = lines.filter((l) => l.flags.includes('loan_credit'));
    add({
      key: 'new_loans',
      label: 'No new loan during the period',
      required: 'No loan money received',
      found: newLoans.length ? newLoans.slice(0, 3).map((l) => `${aed(l.credit)} on ${dayLabel(l.date)}`).join('; ') : 'None found',
      status: newLoans.length ? 'check' : 'pass',
      action: newLoans.length ? 'A loan taken recently adds an EMI and can be the down payment: banks ask for its details.' : undefined,
    });
  }

  let incomeUsedAed: number | null = null;
  let dbrPct: number | null = null;
  if (req.loanAmountAed > 0) {
    incomeUsedAed =
      declared != null && statementIncomeAed != null
        ? isSelfEmployed
          ? Math.min(declared, statementIncomeAed)
          : statementIncomeAed < declared * 0.9
            ? statementIncomeAed
            : declared
        : declared ?? statementIncomeAed;
    const rate = req.ratePct && req.ratePct > 0 ? req.ratePct : isNonResident ? 4.99 : 3.99;
    const stress = Math.round((rate + 2) * 100) / 100;
    const tenor = Math.max(1, Math.min(25, req.tenorYears || 25));
    const newEmi = calculateMonthlyEmi(req.loanAmountAed, stress, tenor);
    const debts = Math.max(declaredEmis ?? 0, loanLikeTotal);
    const cards = Math.round(Math.max(0, req.creditCardLimitsAed) * 0.05);
    const total = newEmi + debts + cards;
    dbrPct = incomeUsedAed && incomeUsedAed > 0 ? Math.round((total / incomeUsedAed) * 1000) / 10 : null;
    add({
      key: 'dbr',
      label: 'Debts within 50% of income (DBR)',
      required: `New loan ${aed(req.loanAmountAed)} over ${tenor} years at ${stress}% stress rate`,
      found:
        dbrPct == null
          ? 'No income to test'
          : `DBR ${pct(dbrPct)}: new EMI ${aed(newEmi)} + debts ${aed(debts)} + cards ${aed(cards)} (5% of limits) on ${aed(incomeUsedAed!)}${!isSelfEmployed && declared != null && incomeUsedAed !== declared ? ' (statement salary, lower than declared)' : ''}`,
      status: dbrPct == null ? 'check' : dbrPct <= 50 ? 'pass' : 'fail',
      action:
        dbrPct == null
          ? 'Enter the declared income, or add the salary account.'
          : dbrPct > 50
            ? `Over the CBUAE 50% cap: lower the loan, close a loan or card limit, add a co-borrower, or extend the tenor.`
            : undefined,
    });
  }

  // ---- Conduct of the account
  if (lines.length) {
    const returned = lines.filter((l) => l.flags.includes('returned_cheque'));
    add({
      key: 'returned_cheques',
      label: 'No returned cheques',
      required: 'No returned or bounced items',
      found: returned.length ? `${returned.length}: ${returned.slice(0, 3).map((l) => dayLabel(l.date)).join(', ')}` : 'None found',
      status: returned.length ? 'fail' : 'pass',
      action: returned.length ? 'Get a written explanation and proof it was settled; many banks decline with recent returns.' : undefined,
    });

    const lows = analyses.map((a, i) => (a.lowestBalance == null ? null : a.lowestBalance * fxOf(i))).filter((n): n is number => n != null);
    const lowest = lows.length ? Math.min(...lows) : null;
    add({
      key: 'no_overdraft',
      label: 'Balance stays above zero',
      required: 'No overdraft',
      found: lowest == null ? 'No running balance on the statement' : `Lowest daily balance ${aed(lowest)}`,
      status: lowest == null ? 'check' : lowest < 0 ? 'check' : 'pass',
      action: lowest != null && lowest < 0 ? 'Overdraft use is read as a sign of stretched finances: be ready to explain it.' : undefined,
    });

    const creditsTotal = counted.reduce((s, l) => s + l.credit, 0);
    const cash = counted.filter((l) => l.flags.includes('cash_deposit')).reduce((s, l) => s + l.credit, 0);
    const cashShare = creditsTotal > 0 ? (cash / creditsTotal) * 100 : 0;
    const cashLimit = isSelfEmployed ? 50 : 25;
    add({
      key: 'cash_deposits',
      label: 'Cash deposits',
      required: `Cash no more than ${cashLimit}% of credits`,
      found: cash > 0 ? `${pct(cashShare)} of credits (${aed(cash)})` : 'No cash deposits',
      status: cashShare > cashLimit ? 'check' : 'pass',
      action: cashShare > cashLimit ? 'Banks may not count cash deposits as income: keep proof of where the cash came from.' : undefined,
    });

    if (!isSelfEmployed) {
      const monthly = Math.max(averageSalaryAed ?? 0, declared ?? 0, 5000);
      const salaryKeys = new Set(salaryByMonth.map((m) => m.payer).filter(Boolean));
      const big = counted
        .filter((l) => l.credit >= monthly && !l.flags.includes('salary') && !salaryKeys.has(l.payer))
        .sort((x, y) => y.credit - x.credit);
      add({
        key: 'large_credits',
        label: 'Large credits explained',
        required: `Credits above ${aed(monthly)} other than salary`,
        found: big.length ? `${big.length}: ${big.slice(0, 3).map((l) => `${aed(l.credit)} on ${dayLabel(l.date)} (${l.description.slice(0, 40)})`).join('; ')}` : 'None',
        status: big.length ? 'check' : 'pass',
        action: big.length ? 'Banks ask where large credits came from: keep a gift letter, sale or end-of-service proof.' : undefined,
      });
    }
  }

  // ---- Own funds for the down payment and fees (purchases)
  if (PURCHASE_TYPES.test(req.transactionType) && req.propertyValueAed > 0 && req.loanAmountAed > 0 && lines.length) {
    const fees = calculateDldClosingCosts(req.propertyValueAed, req.loanAmountAed, { transactionType: 'Resale' }).total;
    const needed = Math.max(0, req.propertyValueAed - req.loanAmountAed) + fees;
    const latest = sumMoney(analyses.map((a, i) => (a.closingBalance ?? 0) * fxOf(i)));
    add({
      key: 'down_payment_funds',
      label: 'Funds for the down payment and fees',
      required: `${aed(needed)} (down payment ${aed(req.propertyValueAed - req.loanAmountAed)} + fees about ${aed(fees)})`,
      found: `Latest balance ${aed(latest)} across ${statements.length} account${statements.length === 1 ? '' : 's'}${req.downPaymentAvailableAed ? `; client declared ${aed(req.downPaymentAvailableAed)} available` : ''}`,
      status: latest >= needed ? 'pass' : 'check',
      action: latest >= needed ? undefined : `${aed(needed - latest)} short on these statements: get the account holding the funds, or a gift letter and the giver's statement.`,
    });
  }

  return {
    checks,
    passed: checks.filter((c) => c.status === 'pass').length,
    toCheck: checks.filter((c) => c.status === 'check').length,
    failed: checks.filter((c) => c.status === 'fail').length,
    isSelfEmployed,
    monthsRequired,
    salaryByMonth,
    averageSalaryAed,
    statementIncomeAed,
    incomeUsedAed,
    dbrPct,
  };
}
