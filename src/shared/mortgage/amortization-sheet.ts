/**
 * Amortization Sheet: the company's Excel file "Amortization Betterway.xls" as an editable document.
 *
 * It keeps the four sheets of the workbook (three banks and "Calculation") and its formulas:
 *   EMI            = PMT(rate / 12, months left, balance), worked out again every month
 *   Life insurance = balance × yearly % / 12
 *   Interest       = balance × rate / 12
 *   Principal      = EMI − interest
 *   Balance        = balance − principal − lump sum (a lump sum lowers the next EMI, not the number of months)
 * Nothing is rounded here; figures are rounded only where they are shown.
 */

/** The workbook has room for 360 monthly lines. */
export const AMORT_MAX_MONTHS = 360;
export const AMORT_BANK_COUNT = 3;
const MAX_NOTES = 12;

export interface AmortBank {
  name: string;
  tenorMonths: number;
  fixedRatePct: number;
  fixedMonths: number;
  variableRatePct: number;
  /** Life insurance for a year, as % of the balance. */
  lifeInsurancePct: number;
  /** Extra payments: month number → AED. */
  lumpSums: Record<string, number>;
  note: string;
}

export interface AmortSheet {
  propertyValueAed: number;
  /** Part of the property price the bank pays. */
  bankPct: number;
  /** Part of the DLD fee and of the agent fee the bank pays. The workbook uses the same % as for the price. */
  dldBankPct: number;
  agentBankPct: number;
  dldPct: number;
  agentPct: number;
  registrationPct: number;
  processingPct: number;
  brokerPct: number;
  trusteeAed: number;
  titleDeedAed: number;
  valuationAed: number;
  banks: AmortBank[];
  notes: string[];
}

export interface AmortRow {
  month: number;
  ratePct: number;
  totalEmi: number;
  emi: number;
  lifeInsurance: number;
  interest: number;
  principal: number;
  lumpSum: number;
  balance: number;
}

export interface AmortCostLine {
  key: string;
  label: string;
  total: number;
  bankPct: number | null;
  bank: number | null;
  /** null = shown, but not part of what the customer pays in the workbook. */
  customer: number | null;
}

const bank = (name: string, fixedRatePct: number, variableRatePct: number, lifeInsurancePct: number, note = ''): AmortBank => ({
  name,
  tenorMonths: 300,
  fixedRatePct,
  fixedMonths: 36,
  variableRatePct,
  lifeInsurancePct,
  lumpSums: {},
  note,
});

/** The figures the workbook opens with. */
export function defaultAmortSheet(): AmortSheet {
  return {
    propertyValueAed: 1_000_000,
    bankPct: 80,
    dldBankPct: 80,
    agentBankPct: 80,
    dldPct: 4.05,
    agentPct: 2.05,
    registrationPct: 0.25,
    processingPct: 1,
    brokerPct: 2,
    trusteeAed: 4200,
    titleDeedAed: 580,
    valuationAed: 3150,
    banks: [
      bank('Bank 1', 4.99, 3.75, 0.36),
      bank('Bank 2', 4.79, 3.75, 0.14, '3 months EIBOR 2% + 1.79% (assumed EIBOR after 5 years)'),
      bank('Bank 3', 5.49, 4, 0.36),
    ],
    notes: [
      'The above calculations are approximate and based on your property value and approved loan amount.',
      'The EMI may vary slightly depending on the bank’s process.',
      'Some banks waive the processing fee when the salary is transferred to them.',
    ],
  };
}

const num = (v: unknown, fallback: number, max: number) => {
  const n = typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
};
const months = (v: unknown, fallback: number, min: number) => Math.max(min, Math.round(num(v, fallback, AMORT_MAX_MONTHS)));
const text = (v: unknown, fallback: string, max: number) => (typeof v === 'string' ? v.slice(0, max) : fallback);
const MAX_AED = 1_000_000_000;

/** Makes a complete, safe sheet out of anything saved or sent. */
export function normalizeAmortSheet(raw: unknown): AmortSheet {
  const d = defaultAmortSheet();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AmortSheet, unknown>>;
  const rawBanks = Array.isArray(r.banks) ? r.banks : [];
  const bankPct = num(r.bankPct, d.bankPct, 100);
  return {
    propertyValueAed: num(r.propertyValueAed, d.propertyValueAed, MAX_AED),
    bankPct,
    dldBankPct: num(r.dldBankPct, bankPct, 100),
    agentBankPct: num(r.agentBankPct, bankPct, 100),
    dldPct: num(r.dldPct, d.dldPct, 100),
    agentPct: num(r.agentPct, d.agentPct, 100),
    registrationPct: num(r.registrationPct, d.registrationPct, 100),
    processingPct: num(r.processingPct, d.processingPct, 100),
    brokerPct: num(r.brokerPct, d.brokerPct, 100),
    trusteeAed: num(r.trusteeAed, d.trusteeAed, MAX_AED),
    titleDeedAed: num(r.titleDeedAed, d.titleDeedAed, MAX_AED),
    valuationAed: num(r.valuationAed, d.valuationAed, MAX_AED),
    banks: d.banks.map((def, i) => {
      const b = (rawBanks[i] && typeof rawBanks[i] === 'object' ? rawBanks[i] : {}) as Partial<Record<keyof AmortBank, unknown>>;
      const lumpSums: Record<string, number> = {};
      if (b.lumpSums && typeof b.lumpSums === 'object') {
        for (const [k, v] of Object.entries(b.lumpSums)) {
          const month = Number(k);
          const aed = num(v, 0, MAX_AED);
          if (Number.isInteger(month) && month >= 1 && month <= AMORT_MAX_MONTHS && aed > 0) lumpSums[String(month)] = aed;
        }
      }
      return {
        name: text(b.name, def.name, 60).trim() || def.name,
        tenorMonths: months(b.tenorMonths, def.tenorMonths, 1),
        fixedRatePct: num(b.fixedRatePct, def.fixedRatePct, 100),
        fixedMonths: months(b.fixedMonths, def.fixedMonths, 0),
        variableRatePct: num(b.variableRatePct, def.variableRatePct, 100),
        lifeInsurancePct: num(b.lifeInsurancePct, def.lifeInsurancePct, 100),
        lumpSums,
        note: text(b.note, def.note, 300),
      };
    }),
    notes: Array.isArray(r.notes) ? r.notes.slice(0, MAX_NOTES).map(n => text(n, '', 400)) : d.notes,
  };
}

/** Excel's PMT for a loan, as a positive amount. */
export function pmt(monthlyRate: number, monthsLeft: number, balance: number): number {
  if (monthsLeft <= 0) return 0;
  if (monthlyRate === 0) return balance / monthsLeft;
  return (balance * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -monthsLeft));
}

export function amortCosts(s: AmortSheet) {
  const share = (total: number, pct: number) => ({ total, bankPct: pct, bank: (total * pct) / 100, customer: total - (total * pct) / 100 });
  const financed: AmortCostLine[] = [
    { key: 'property', label: 'Property value', ...share(s.propertyValueAed, s.bankPct) },
    { key: 'dld', label: 'DLD fee, with VAT', ...share((s.propertyValueAed * s.dldPct) / 100, s.dldBankPct) },
    { key: 'agent', label: 'Real estate agent, with VAT', ...share((s.propertyValueAed * s.agentPct) / 100, s.agentBankPct) },
  ];
  const loanAed = financed.reduce((sum, l) => sum + (l.bank ?? 0), 0);
  const paidByCustomer = (key: string, label: string, total: number): AmortCostLine => ({ key, label, total, bankPct: null, bank: null, customer: total });
  const lines: AmortCostLine[] = [
    ...financed,
    paidByCustomer('registration', 'Mortgage registration', (loanAed * s.registrationPct) / 100),
    paidByCustomer('processing', 'Bank processing fee (approx.)', (loanAed * s.processingPct) / 100),
    paidByCustomer('trustee', 'Trustee fee (fixed)', s.trusteeAed),
    paidByCustomer('titleDeed', 'Title deed fee (fixed)', s.titleDeedAed),
    paidByCustomer('valuation', 'Valuation fee (approx.)', s.valuationAed),
    // As in the workbook: counted in the total price, not in "Customer pays".
    { key: 'broker', label: 'Loan arrangement, broker fee', total: (loanAed * s.brokerPct) / 100, bankPct: null, bank: null, customer: null },
  ];
  return {
    lines,
    loanAed,
    totalAed: lines.reduce((sum, l) => sum + l.total, 0),
    customerPaysAed: lines.reduce((sum, l) => sum + (l.customer ?? 0), 0),
  };
}

export function amortSchedule(loanAed: number, b: AmortBank): AmortRow[] {
  const rows: AmortRow[] = [];
  let balance = loanAed;
  for (let month = 1; month <= b.tenorMonths; month++) {
    const ratePct = month > b.fixedMonths ? b.variableRatePct : b.fixedRatePct;
    const rate = ratePct / 100 / 12;
    const emi = pmt(rate, b.tenorMonths - month + 1, balance);
    const lifeInsurance = (balance * b.lifeInsurancePct) / 100 / 12;
    const interest = balance * rate;
    const principal = emi - interest;
    // A lump sum never pays back more than what is still owed.
    const lumpSum = Math.min(b.lumpSums[String(month)] ?? 0, Math.max(0, balance - principal));
    balance = balance - principal - lumpSum;
    if (Math.abs(balance) < 1e-6) balance = 0;
    rows.push({ month, ratePct, totalEmi: emi + lifeInsurance, emi, lifeInsurance, interest, principal, lumpSum, balance });
  }
  return rows;
}

export function calcAmortSheet(s: AmortSheet) {
  const costs = amortCosts(s);
  const banks = s.banks.map(b => {
    const rows = amortSchedule(costs.loanAed, b);
    const afterFixed = rows[b.fixedMonths];
    return {
      rows,
      firstEmiAed: rows[0]?.totalEmi ?? 0,
      /** Monthly payment in the first month at the variable rate; null when the whole term is fixed. */
      variableEmiAed: b.fixedMonths > 0 && afterFixed ? afterFixed.totalEmi : null,
      totalInterestAed: rows.reduce((sum, r) => sum + r.interest, 0),
      totalInsuranceAed: rows.reduce((sum, r) => sum + r.lifeInsurance, 0),
      totalLumpSumAed: rows.reduce((sum, r) => sum + r.lumpSum, 0),
    };
  });
  return { costs, banks };
}
