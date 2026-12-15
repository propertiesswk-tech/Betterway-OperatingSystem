/**
 * Server-only ExcelJS (.xlsx) Master Bank Rates Template Generator & Parser.
 *
 * IMPORTANT: Intentionally NOT re-exported from `src/shared/mortgage/index.ts` so Vite browser
 * bundles and React Native Expo mobile apps never pull Node-only `exceljs` or `Buffer`.
 */
import ExcelJS from 'exceljs';
import {
  type BankRateOverride,
  type LiveEiborTenors,
  type ResolvedLiveBank,
} from './live-rates';
import {
  VALID_PROFILES,
  parseOptionalNumber,
  rowObjectToOverride,
  type SheetParseResult,
} from './bank-rate-sheet-sync';

/**
 * Generates an official formatted Excel `.xlsx` Master Bank Rates & Conditions template
 * pre-filled with every UAE bank × 5 profiles (STL, NSTL, SE_FULL, SE_LOW, NR) and current live EIBOR.
 */
export async function buildMasterBankRatesTemplateWorkbook(
  banks: ResolvedLiveBank[],
  eibor: LiveEiborTenors,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Betterway Mortgages OS';
  wb.created = new Date();

  const ws = wb.addWorksheet('Bank Rates & Conditions');
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  ws.columns = [
    { header: 'bank_code', key: 'bank_code', width: 12 },
    { header: 'bank_name', key: 'bank_name', width: 22 },
    { header: 'profile', key: 'profile', width: 10 },
    { header: 'fixed_rate_pct', key: 'fixed_rate_pct', width: 14 },
    { header: 'fixed_months', key: 'fixed_months', width: 13 },
    { header: 'follow_on_margin_pct', key: 'follow_on_margin_pct', width: 18 },
    { header: 'follow_on_eibor_months', key: 'follow_on_eibor_months', width: 20 },
    { header: 'floor_rate_pct', key: 'floor_rate_pct', width: 14 },
    { header: 'processing_fee_pct', key: 'processing_fee_pct', width: 17 },
    { header: 'processing_fee_min_aed', key: 'processing_fee_min_aed', width: 20 },
    { header: 'valuation_fee_aed', key: 'valuation_fee_aed', width: 17 },
    { header: 'life_insurance_pa_pct', key: 'life_insurance_pa_pct', width: 19 },
    { header: 'property_insurance_pa_pct', key: 'property_insurance_pa_pct', width: 22 },
    { header: 'property_ins_free_months', key: 'property_ins_free_months', width: 22 },
    { header: 'min_salary_aed', key: 'min_salary_aed', width: 15 },
    { header: 'max_ltv_pct', key: 'max_ltv_pct', width: 12 },
    { header: 'partial_payment_text', key: 'partial_payment_text', width: 34 },
    { header: 'early_settlement_text', key: 'early_settlement_text', width: 34 },
    { header: 'locations_text', key: 'locations_text', width: 26 },
    { header: 'rate_terms_text', key: 'rate_terms_text', width: 42 },
    { header: 'follow_on_text', key: 'follow_on_text', width: 32 },
    { header: 'effective_date', key: 'effective_date', width: 14 },
    { header: 'circular_ref', key: 'circular_ref', width: 20 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF070E1A' } };
  headerRow.height = 24;

  for (const bank of banks) {
    for (const profile of VALID_PROFILES) {
      const p = bank.profiles[profile];
      if (!p) continue;
      ws.addRow({
        bank_code: bank.code,
        bank_name: bank.name,
        profile,
        fixed_rate_pct: p.fixedRatePct ?? '',
        fixed_months: p.fixedMonths ?? '',
        follow_on_margin_pct: p.followOnMarginPct ?? '',
        follow_on_eibor_months: p.followOnEiborMonths ?? 3,
        floor_rate_pct: p.floorRatePct ?? '',
        processing_fee_pct: p.processingFeePct ?? 0,
        processing_fee_min_aed: p.processingFeeMinAed ?? 0,
        valuation_fee_aed: bank.valuationFeeAed,
        life_insurance_pa_pct: bank.lifeInsurancePaPct,
        property_insurance_pa_pct: bank.propertyInsurancePaPct,
        property_ins_free_months: bank.propertyInsuranceFreeMonths,
        min_salary_aed: p.minSalaryAed ?? '',
        max_ltv_pct: p.maxLtvPct ?? '',
        partial_payment_text: bank.partialPaymentText,
        early_settlement_text: bank.earlySettlementText,
        locations_text: bank.locationsText,
        rate_terms_text: p.rateTermsText,
        follow_on_text: p.followOnText,
        effective_date: p.effectiveDate ?? eibor.asOfDate,
        circular_ref: p.circularRef ?? '',
      });
    }
  }

  const wsEibor = wb.addWorksheet('EIBOR & Base Rate');
  wsEibor.columns = [
    { header: 'metric', key: 'metric', width: 24 },
    { header: 'value', key: 'value', width: 18 },
    { header: 'notes', key: 'notes', width: 42 },
  ];
  wsEibor.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsEibor.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E6954' } };
  wsEibor.addRows([
    { metric: 'as_of_date', value: eibor.asOfDate, notes: 'Official CBUAE fixing date (YYYY-MM-DD)' },
    { metric: 'value_date', value: eibor.valueDate || '', notes: 'CBUAE settlement value date (YYYY-MM-DD)' },
    { metric: 'base_rate_pct', value: eibor.baseRatePct, notes: 'CBUAE Overnight Deposit Facility Base Rate %' },
    { metric: 'overnight', value: eibor.overnight, notes: 'CBUAE Overnight EIBOR %' },
    { metric: 'one_week', value: eibor.oneWeek ?? '', notes: 'CBUAE 1-Week EIBOR %' },
    { metric: 'one_month', value: eibor.oneMonth, notes: 'CBUAE 1-Month EIBOR %' },
    { metric: 'three_month', value: eibor.threeMonth, notes: 'CBUAE 3-Month EIBOR % (primary UAE mortgage benchmark)' },
    { metric: 'six_month', value: eibor.sixMonth, notes: 'CBUAE 6-Month EIBOR %' },
    { metric: 'one_year', value: eibor.oneYear, notes: 'CBUAE 1-Year EIBOR %' },
  ]);

  const wsHelp = wb.addWorksheet('Live Sync Setup');
  wsHelp.columns = [{ header: 'Betterway Mortgages OS — Live Rate Sheet Sync Guide', key: 'guide', width: 92 }];
  wsHelp.getRow(1).font = { bold: true, size: 12 };
  wsHelp.addRows([
    { guide: '1. Edit any bank rate, follow-on margin, fee, insurance, or condition in "Bank Rates & Conditions".' },
    { guide: '2. Upload this .xlsx back into Betterway OS -> Live Market Rates -> Upload Master Sheet for instant Side-by-Side Diff Preview & 1-Click Publish.' },
    { guide: '3. For automatic Google Sheets sync: import this workbook to Google Sheets, click File -> Share -> Publish to web -> CSV, and paste the CSV URL in Live Market Rates.' },
    { guide: '4. Every publish creates an immutable dated snapshot (vN+1). Existing cases, quotes, and approved proposals stay frozen at their original rate forever.' },
  ]);

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/** Parses an uploaded `.xlsx` workbook buffer (via exceljs) into structured bank rate overrides + optional EIBOR sheet. */
export async function parseBankRatesExcelBuffer(buffer: ArrayBuffer | Uint8Array): Promise<SheetParseResult> {
  const wb = new ExcelJS.Workbook();
  const nodeBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer));
  await wb.xlsx.load(nodeBuf as unknown as ExcelJS.Buffer);

  const warnings: string[] = [];
  const overrides: BankRateOverride[] = [];
  let rowsProcessed = 0;
  let eiborPatch: Partial<LiveEiborTenors> | undefined;

  const rateSheet =
    wb.getWorksheet('Bank Rates & Conditions') ||
    wb.worksheets.find((w) => /rate|bank/i.test(w.name)) ||
    wb.worksheets[0];

  if (rateSheet) {
    const headers: string[] = [];
    rateSheet.getRow(1).eachCell((cell, col) => {
      headers[col] = String(cell.value ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9%]+/g, '_')
        .replace(/^_|_$/g, '');
    });

    for (let r = 2; r <= rateSheet.rowCount; r++) {
      const row = rateSheet.getRow(r);
      const rec: Record<string, unknown> = {};
      let hasData = false;
      row.eachCell((cell, col) => {
        const key = headers[col];
        if (!key) return;
        const rawCellVal = cell.value && typeof cell.value === 'object' && 'result' in cell.value
          ? (cell.value as { result: unknown }).result
          : cell.value;
        const val = rawCellVal instanceof Date && !Number.isNaN(rawCellVal.getTime())
          ? rawCellVal.toISOString().slice(0, 10)
          : rawCellVal;
        if (val !== null && val !== undefined && String(val).trim() !== '') {
          rec[key] = val;
          hasData = true;
        }
      });
      if (!hasData) continue;
      rowsProcessed++;
      const parsed = rowObjectToOverride(rec, r, warnings);
      if (parsed) overrides.push(parsed);
    }
  }

  const eiborSheet = wb.getWorksheet('EIBOR & Base Rate') || wb.worksheets.find((w) => /eibor/i.test(w.name));
  if (eiborSheet) {
    const patch: Partial<LiveEiborTenors> = {};
    for (let r = 2; r <= eiborSheet.rowCount; r++) {
      const k = String(eiborSheet.getRow(r).getCell(1).value ?? '').trim().toLowerCase();
      const rawCell = eiborSheet.getRow(r).getCell(2).value;
      const rawV = rawCell instanceof Date && !Number.isNaN(rawCell.getTime()) ? rawCell.toISOString().slice(0, 10) : rawCell;
      const numV = parseOptionalNumber(rawV);
      if (k === 'as_of_date' && rawV) patch.asOfDate = String(rawV).trim().slice(0, 20);
      if (k === 'value_date' && rawV) patch.valueDate = String(rawV).trim().slice(0, 20);
      if (k === 'base_rate_pct' && numV !== undefined) patch.baseRatePct = numV;
      if (k === 'overnight' && numV !== undefined) patch.overnight = numV;
      if (k === 'one_week' && numV !== undefined) patch.oneWeek = numV;
      if (k === 'one_month' && numV !== undefined) patch.oneMonth = numV;
      if (k === 'three_month' && numV !== undefined) patch.threeMonth = numV;
      if (k === 'six_month' && numV !== undefined) patch.sixMonth = numV;
      if (k === 'one_year' && numV !== undefined) patch.oneYear = numV;
    }
    if (Object.keys(patch).length > 0) eiborPatch = patch;
  }

  return { overrides, eiborPatch, rowsProcessed, warnings };
}
