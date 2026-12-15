import type { LoanProfile } from './proposal-rates';
import {
  type BankRateOverride,
  type LiveEiborTenors,
} from './live-rates';

export const VALID_PROFILES: readonly LoanProfile[] = ['STL', 'NSTL', 'SE_FULL', 'SE_LOW', 'NR'] as const;

const BANK_ALIASES: Array<{ code: string; patterns: RegExp[] }> = [
  { code: 'ENBD', patterns: [/\benbd\b/i, /\bemirates\s*nbd\b/i] },
  { code: 'FAB', patterns: [/\bfab\b/i, /\bfirst\s*abu\s*dhabi\b/i] },
  { code: 'DIB', patterns: [/\bdib\b/i, /\bdubai\s*islamic\b/i] },
  { code: 'ADCB', patterns: [/\badcb\b/i, /\babu\s*dhabi\s*commercial\b/i] },
  { code: 'ADIB', patterns: [/\badib\b/i, /\babu\s*dhabi\s*islamic\b/i] },
  { code: 'RAK', patterns: [/\brakbank\b/i, /\brak\s*bank\b/i, /\brak\b/i] },
  { code: 'MASHREQ', patterns: [/\bmashreq\b/i] },
  { code: 'CBD', patterns: [/\bcbd\b/i, /\bcommercial\s*bank\s*of\s*dubai\b/i] },
  { code: 'EIB', patterns: [/\beib\b/i, /\bemirates\s*islamic\b/i] },
  { code: 'SIB', patterns: [/\bsib\b/i, /\bsharjah\s*islamic\b/i] },
  { code: 'AJMAN', patterns: [/\bajman\s*bank\b/i, /\bajman\b/i] },
  { code: 'NBF', patterns: [/\bnbf\b/i, /\bnational\s*bank\s*of\s*fujairah\b/i] },
  { code: 'HSBC', patterns: [/\bhsbc\b/i] },
  { code: 'SCB', patterns: [/\bscb\b/i, /\bstandard\s*chartered\b/i] },
];

export function resolveBankCodeAlias(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  for (const entry of BANK_ALIASES) {
    if (entry.code.toLowerCase() === clean.toLowerCase()) return entry.code;
    if (entry.patterns.some((p) => p.test(clean))) return entry.code;
  }
  return /^[A-Z0-9_-]{2,12}$/i.test(clean) ? clean.toUpperCase() : null;
}

export function normalizeLoanProfile(raw: string): LoanProfile | null {
  const s = raw.trim().toUpperCase().replace(/[\s\-]+/g, '_');
  if (VALID_PROFILES.includes(s as LoanProfile)) return s as LoanProfile;
  if (/^SALARY_TRANSFER|SALARIED_STL|\bSTL\b/.test(s)) return 'STL';
  if (/^NON_SALARY|NO_SALARY|SALARIED_NSTL|\bNSTL\b/.test(s)) return 'NSTL';
  if (/SELF.*LOW|LOW_DOC|SE_LOW/.test(s)) return 'SE_LOW';
  if (/SELF.*FULL|FULL_DOC|SELF_EMPLOYED|SE_FULL/.test(s)) return 'SE_FULL';
  if (/NON_RES|NONRESIDENT|\bNR\b/.test(s)) return 'NR';
  return null;
}

export interface SheetParseResult {
  overrides: BankRateOverride[];
  eiborPatch?: Partial<LiveEiborTenors>;
  rowsProcessed: number;
  warnings: string[];
}

export function parseOptionalNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const s = String(raw).trim();
  if (!s || s === '—' || s === '-' || /^n\/?a$/i.test(s)) return undefined;
  if (/^(nil|waived|free|zero)$/i.test(s)) return 0;
  const cleaned = s.replace(/AED|%|,|\/-/gi, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function parseOptionalText(raw: unknown, maxLen = 400): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const s = String(raw).trim();
  if (!s || s === '—') return undefined;
  return s.slice(0, maxLen);
}

export function rowObjectToOverride(rec: Record<string, unknown>, rowIndex: number, warnings: string[]): BankRateOverride | null {
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (k in rec && rec[k] !== undefined && rec[k] !== null && String(rec[k]).trim() !== '') {
        return rec[k];
      }
    }
    return undefined;
  };

  const rawBank = String(get('bank_code', 'bankcode', 'bank', 'bank_name', 'lender') ?? '').trim();
  const rawProfile = String(get('profile', 'loan_profile', 'segment', 'borrower_profile') ?? '').trim();
  if (!rawBank && !rawProfile) return null;

  const bankCode = resolveBankCodeAlias(rawBank);
  const profile = normalizeLoanProfile(rawProfile || 'STL');
  if (!bankCode) {
    warnings.push(`Row ${rowIndex}: unrecognized bank "${rawBank}" skipped.`);
    return null;
  }
  if (!profile) {
    warnings.push(`Row ${rowIndex}: unrecognized profile "${rawProfile}" skipped.`);
    return null;
  }

  const fixedRatePct = parseOptionalNumber(get('fixed_rate_pct', 'fixed_rate', 'rate_pct', 'rate', 'fixed_%'));
  if (fixedRatePct !== undefined && (fixedRatePct <= 0 || fixedRatePct > 25)) {
    warnings.push(`Row ${rowIndex} (${bankCode} ${profile}): fixed_rate_pct "${fixedRatePct}" out of 0.01–25% bounds.`);
    return null;
  }

  const eiborM = parseOptionalNumber(get('follow_on_eibor_months', 'eibor_months', 'eibor_tenor'));
  const followOnEiborMonths = eiborM !== undefined && [1, 3, 6, 12].includes(Math.round(eiborM)) ? Math.round(eiborM) : undefined;

  return {
    bankCode,
    profile,
    fixedRatePct,
    fixedMonths: parseOptionalNumber(get('fixed_months', 'fixed_period_months', 'tenure_fixed_months')),
    followOnMarginPct: parseOptionalNumber(get('follow_on_margin_pct', 'margin_pct', 'revert_margin_pct', 'margin')),
    followOnEiborMonths,
    floorRatePct: parseOptionalNumber(get('floor_rate_pct', 'floor_pct', 'min_rate_pct')),
    processingFeePct: parseOptionalNumber(get('processing_fee_pct', 'processing_pct', 'pf_pct')),
    processingFeeMinAed: parseOptionalNumber(get('processing_fee_min_aed', 'pf_min_aed')),
    processingText: parseOptionalText(get('processing_text'), 200),
    valuationFeeAed: parseOptionalNumber(get('valuation_fee_aed', 'valuation_aed', 'valuation')),
    valuationText: parseOptionalText(get('valuation_text'), 200),
    lifeInsurancePaPct: parseOptionalNumber(get('life_insurance_pa_pct', 'life_ins_pct', 'life_insurance_pct')),
    lifeInsuranceText: parseOptionalText(get('life_insurance_text'), 200),
    propertyInsurancePaPct: parseOptionalNumber(get('property_insurance_pa_pct', 'property_ins_pct', 'prop_ins_pct')),
    propertyInsuranceText: parseOptionalText(get('property_insurance_text'), 200),
    propertyInsuranceFreeMonths: parseOptionalNumber(get('property_ins_free_months', 'prop_ins_free_months')),
    minSalaryAed: parseOptionalNumber(get('min_salary_aed', 'minimum_salary_aed')),
    maxLtvPct: parseOptionalNumber(get('max_ltv_pct', 'max_ltv')),
    partialPaymentText: parseOptionalText(get('partial_payment_text', 'partial_settlement'), 350),
    earlySettlementText: parseOptionalText(get('early_settlement_text', 'early_settlement'), 350),
    locationsText: parseOptionalText(get('locations_text', 'locations', 'emirates'), 200),
    rateTermsText: parseOptionalText(get('rate_terms_text', 'terms', 'conditions'), 500),
    followOnText: parseOptionalText(get('follow_on_text', 'reversion_terms'), 300),
    effectiveDate: parseOptionalText(get('effective_date', 'as_of_date'), 24),
    circularRef: parseOptionalText(get('circular_ref', 'circular', 'source_ref'), 80),
    note: parseOptionalText(get('note', 'notes'), 160),
  };
}

/** RFC-4180 CSV parser handling quoted fields, embedded commas, and CRLF/LF newlines. */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseBankRatesCsvText(csvText: string): SheetParseResult {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  const warnings: string[] = [];
  const overrides: BankRateOverride[] = [];
  if (rows.length < 2) {
    return { overrides: [], rowsProcessed: 0, warnings: ['CSV has no data rows.'] };
  }

  const headers = rows[0].map((h) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9%]+/g, '_')
      .replace(/^_|_$/g, ''),
  );

  let rowsProcessed = 0;
  for (let r = 1; r < rows.length; r++) {
    const rec: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) rec[headers[c]] = rows[r][c] ?? '';
    }
    rowsProcessed++;
    const parsed = rowObjectToOverride(rec, r + 1, warnings);
    if (parsed) overrides.push(parsed);
  }

  return { overrides, rowsProcessed, warnings };
}

/** Validates and normalizes Google Sheets URLs (prevents SSRF — strictly allows Google Sheets HTTPS hosts only). */
export function normalizeGoogleSheetCsvUrl(rawUrl: string): string | null {
  const clean = rawUrl.trim();
  if (!clean) return null;
  try {
    const u = new URL(clean);
    if (u.protocol !== 'https:') return null;
    if (u.hostname !== 'docs.google.com' && u.hostname !== 'sheets.googleapis.com') return null;
    if (!u.pathname.startsWith('/spreadsheets/')) return null;

    // Auto-convert standard edit/view links like /spreadsheets/d/<ID>/edit#gid=0 -> CSV export link
    const idMatch = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(u.pathname);
    if (idMatch && !u.pathname.includes('/export') && !u.searchParams.has('output')) {
      const gidMatch = /gid=(\d+)/.exec(u.hash || u.search);
      const gid = gidMatch ? `&gid=${gidMatch[1]}` : '';
      return `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv${gid}`;
    }
    return u.toString();
  } catch {
    return null;
  }
}

export async function fetchAndParseGoogleSheetRates(rawUrl: string): Promise<SheetParseResult & { normalizedUrl: string }> {
  const normalizedUrl = normalizeGoogleSheetCsvUrl(rawUrl);
  if (!normalizedUrl) {
    throw new Error('Provide a valid https://docs.google.com/spreadsheets/... link (Published to Web as CSV or shared view link).');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(normalizedUrl, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Google Sheet returned HTTP ${res.status}. Ensure the sheet is set to "Anyone with link can view" or "Publish to web -> CSV".`);
    }
    const text = await res.text();
    if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      throw new Error('Google returned a sign-in HTML page instead of CSV. Click File -> Share -> Publish to web -> CSV in Google Sheets.');
    }
    const parsed = parseBankRatesCsvText(text);
    return { ...parsed, normalizedUrl };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic Bank RM Rate Circular Parser:
 * Extracts structured rate & condition updates from pasted RM emails, WhatsApp bulletins, or PDF circular text.
 * Example line:
 *   "ENBD STL: 3.89% fixed for 3 years, follow-on 1.75% + 3M EIBOR, processing 0.50%, valuation AED 2,625"
 */
export function parseRmRateCircularText(rawText: string): SheetParseResult {
  const text = String(rawText || '').trim();
  const warnings: string[] = [];
  const overrides: BankRateOverride[] = [];
  if (!text) return { overrides: [], rowsProcessed: 0, warnings: ['Empty circular text.'] };

  const lines = text
    .split(/\r?\n|(?=\b(?:ENBD|Emirates\s+NBD|FAB|First\s+Abu\s+Dhabi|DIB|Dubai\s+Islamic|ADCB|ADIB|RAKBANK|Mashreq|CBD|EIB|Emirates\s+Islamic|SIB|Sharjah\s+Islamic|HSBC|Standard\s+Chartered|SCB)\b)/i)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  let currentBank: string | null = null;
  let rowsProcessed = 0;
  const dubaiDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date());

  for (const line of lines) {
    rowsProcessed++;
    // Detect bank mentioned on this line (or inherit header bank)
    let detectedBank: string | null = null;
    for (const b of BANK_ALIASES) {
      if (b.patterns.some((p) => p.test(line))) {
        detectedBank = b.code;
        break;
      }
    }
    if (detectedBank) currentBank = detectedBank;
    if (!currentBank) continue;

    // Detect profile
    let profile: LoanProfile = 'STL';
    if (/\b(?:non[\s-]?resident|\bnr\b)\b/i.test(line)) profile = 'NR';
    else if (/\b(?:se[\s_-]?low|low[\s-]?doc)\b/i.test(line)) profile = 'SE_LOW';
    else if (/\b(?:se[\s_-]?full|self[\s-]?employed|full[\s-]?doc)\b/i.test(line)) profile = 'SE_FULL';
    else if (/\b(?:nstl|non[\s-]?salary|no[\s-]?salary)\b/i.test(line)) profile = 'NSTL';
    else if (/\b(?:stl|salary\s*transfer|salaried)\b/i.test(line)) profile = 'STL';

    // Extract fixed rate % (avoid matching processing fee / life insurance / follow-on margin when no fixed rate is stated)
    const strippedFees = line
      .replace(/(?:processing|pf|life|prop(?:erty)?|follow[\s-]?on|revert|margin)[^,;.]*?%/gi, ' ')
      .replace(/\d{1,2}\.\d{1,3}\s*%\s*\+\s*(?:1|3|6|12)\s*(?:m|month|months)\s*eibor/gi, ' ');
    const fixedMatch =
      /(\d{1,2}\.\d{1,3})\s*%?\s*(?:p\.?a\.?\s*)?(?:fixed|fix|intro)/i.exec(line) ||
      /(?:fixed|fix|rate)\s*(?:at|to|:|is|of)?\s*(\d{1,2}\.\d{1,3})\s*%/i.exec(strippedFees) ||
      /[:\-]\s*(\d{1,2}\.\d{1,3})\s*%/i.exec(strippedFees);
    const fixedRatePct = fixedMatch ? Number(fixedMatch[1]) : undefined;

    // Fixed period in years or months
    const fixedYearsMatch = /(\d{1,2})\s*(?:years?|yrs?|y)\b/i.exec(line);
    const fixedMonthsMatch = /(\d{2,3})\s*(?:months?|mo|mths)\b/i.exec(line);
    const fixedMonths = fixedMonthsMatch
      ? Number(fixedMonthsMatch[1])
      : fixedYearsMatch
        ? Number(fixedYearsMatch[1]) * 12
        : undefined;

    // Follow-on margin + EIBOR tenor (e.g. "1.75% + 3M EIBOR" or "3M EIBOR + 1.69%")
    const followOnA = /(\d{1,2}\.\d{1,3})\s*%\s*\+\s*(1|3|6|12)\s*(?:m|month|months)\s*eibor/i.exec(line);
    const followOnB = /(1|3|6|12)\s*(?:m|month|months)\s*eibor\s*\+\s*(\d{1,2}\.\d{1,3})\s*%/i.exec(line);
    const followOnMarginPct = followOnA ? Number(followOnA[1]) : followOnB ? Number(followOnB[2]) : undefined;
    const followOnEiborMonths = followOnA ? Number(followOnA[2]) : followOnB ? Number(followOnB[1]) : undefined;

    // Processing fee %
    const pfNil = /(?:processing|pf)\s*(?:fee)?\s*(?:is|:)?\s*(?:nil|waived|free|0%)/i.test(line);
    const pfMatch = /(?:processing|pf)\s*(?:fee)?\s*(?:is|:|at)?\s*(\d(?:\.\d{1,3})?)\s*%/i.exec(line);
    const processingFeePct = pfNil ? 0 : pfMatch ? Number(pfMatch[1]) : undefined;

    // Valuation fee AED
    const valMatch = /valuation\s*(?:fee)?\s*(?:is|:|at)?\s*(?:aed\s*)?([\d,]{3,6})/i.exec(line);
    const valuationFeeAed = valMatch ? Number(valMatch[1].replace(/,/g, '')) : undefined;

    // Life & property insurance %
    const lifeMatch = /life\s*(?:ins(?:urance)?)?\s*(?:is|:|at)?\s*(\d\.\d{2,4})\s*%/i.exec(line);
    const propMatch = /prop(?:erty)?\s*(?:ins(?:urance)?)?\s*(?:is|:|at)?\s*(\d\.\d{2,5})\s*%/i.exec(line);
    const lifeInsurancePaPct = lifeMatch ? Number(lifeMatch[1]) : undefined;
    const propertyInsurancePaPct = propMatch ? Number(propMatch[1]) : undefined;

    // Min salary AED
    const salMatch = /(?:min(?:imum)?\s*salary|salary)\s*(?:of|:|>=?)?\s*(?:aed\s*)?(\d{1,3}(?:,\d{3})+|\d{2,3}k)/i.exec(line);
    let minSalaryAed: number | undefined;
    if (salMatch) {
      const rawS = salMatch[1].toLowerCase().replace(/,/g, '');
      minSalaryAed = rawS.endsWith('k') ? Number(rawS.slice(0, -1)) * 1000 : Number(rawS);
    }

    const hasAnyMetric =
      fixedRatePct !== undefined ||
      followOnMarginPct !== undefined ||
      processingFeePct !== undefined ||
      valuationFeeAed !== undefined ||
      lifeInsurancePaPct !== undefined ||
      propertyInsurancePaPct !== undefined;

    if (!hasAnyMetric) continue;

    overrides.push({
      bankCode: currentBank,
      profile,
      fixedRatePct,
      fixedMonths,
      followOnMarginPct,
      followOnEiborMonths,
      processingFeePct,
      valuationFeeAed,
      lifeInsurancePaPct,
      propertyInsurancePaPct,
      minSalaryAed,
      effectiveDate: dubaiDate,
      circularRef: 'RM Rate Circular',
      note: line.slice(0, 140),
    });
  }

  if (overrides.length === 0) {
    warnings.push('No bank rate updates detected. Include bank code (e.g. ENBD, FAB, DIB, RAK) and rate % (e.g. "ENBD STL: 3.89% fixed 3Y, follow-on 1.75% + 3M EIBOR").');
  }

  return { overrides, rowsProcessed, warnings };
}
