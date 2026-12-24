import ExcelJS from 'exceljs'
import { AMORT_MAX_MONTHS, calcAmortSheet, type AmortSheet } from '../../shared/mortgage/amortization-sheet'
import { applyExcelPrintHeaderFooter, sanitizeSpreadsheetCell, styleExcelCorporateTableHeader } from './excel-letterhead'

const MONEY = '#,##0.00'
const PCT = '0.00%'
const FIRST = 10
const LAST = FIRST + AMORT_MAX_MONTHS - 1
const INPUT_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF8EB' } }

/**
 * The amortization sheet as an Excel file with working formulas, on the same cells as the company's own
 * workbook (inputs in C3:F5, schedule from row 9, "Calculation" from row 3), so it can be changed further in Excel.
 */
export async function buildAmortizationWorkbook(title: string, s: AmortSheet): Promise<Buffer> {
  const { costs, banks } = calcAmortSheet(s)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Betterway Mortgage Broker L.L.C'
  wb.created = new Date()
  wb.calcProperties.fullCalcOnLoad = true
  const calc = wb.addWorksheet('Calculation')
  const sheetName = (i: number) => `Bank ${i + 1}`

  const put = (ws: ExcelJS.Worksheet, ref: string, value: ExcelJS.CellValue, numFmt?: string, input = false) => {
    const c = ws.getCell(ref)
    c.value = typeof value === 'string' ? (sanitizeSpreadsheetCell(value) as string) : value
    if (numFmt) c.numFmt = numFmt
    if (input) c.fill = INPUT_FILL
    return c
  }
  const f = (formula: string, result: number | string): ExcelJS.CellFormulaValue => ({ formula, result })

  // ---- Calculation ----
  calc.columns = [{ width: 4 }, { width: 34 }, { width: 16 }, { width: 11 }, { width: 16 }, { width: 17 }, { width: 18 }, { width: 18 }]
  const bold = (ws: ExcelJS.Worksheet, ref: string, value: string, size = 11) => (put(ws, ref, value).font = { bold: true, size })
  const tableHeader = (row: number, labels: string[]) => {
    labels.forEach((l, i) => put(calc, `${String.fromCharCode(66 + i)}${row}`, l))
    styleExcelCorporateTableHeader(calc.getRow(row), labels.length + 1)
  }
  bold(calc, 'B1', title, 13)
  tableHeader(3, ['Summary', 'Amount'])
  put(calc, 'B4', 'Property value')
  put(calc, 'C4', s.propertyValueAed, MONEY, true)
  put(calc, 'B5', 'Mortgage loan')
  put(calc, 'C5', f('E18', costs.loanAed), MONEY)
  put(calc, 'B6', 'Customer to pay')
  put(calc, 'C6', f('F18', costs.customerPaysAed), MONEY)

  tableHeader(8, ['Details', 'Total amount', 'Bank %', 'Bank’s cheque', 'Customer pays'])
  const totals: Record<string, ExcelJS.CellValue> = {
    property: f('C4', s.propertyValueAed),
    dld: f(`C9*${s.dldPct}/100`, costs.lines[1]!.total),
    agent: f(`C9*${s.agentPct}/100`, costs.lines[2]!.total),
    registration: f(`E18*${s.registrationPct}/100`, costs.lines[3]!.total),
    processing: f(`E18*${s.processingPct}/100`, costs.lines[4]!.total),
    broker: f(`E18*${s.brokerPct}/100`, costs.lines[8]!.total),
  }
  costs.lines.forEach((l, i) => {
    const r = 9 + i
    put(calc, `B${r}`, l.label)
    put(calc, `C${r}`, totals[l.key] ?? l.total, MONEY, !totals[l.key])
    if (l.bankPct != null) {
      // As in the workbook, the fees follow the % of the price unless they were given their own.
      put(calc, `D${r}`, i > 0 && l.bankPct === s.bankPct ? f('D9', l.bankPct / 100) : l.bankPct / 100, PCT, true)
      put(calc, `E${r}`, f(`C${r}*D${r}`, l.bank ?? 0), MONEY)
    }
    if (l.customer != null) put(calc, `F${r}`, f(`C${r}-E${r}`, l.customer), MONEY)
  })
  bold(calc, 'B18', 'Total price')
  put(calc, 'C18', f('SUM(C9:C17)', costs.totalAed), MONEY)
  put(calc, 'E18', f('SUM(E9:E17)', costs.loanAed), MONEY)
  put(calc, 'F18', f('SUM(F9:F17)', costs.customerPaysAed), MONEY)
  for (const col of 'BCDEF') calc.getCell(`${col}18`).font = { bold: true }

  tableHeader(20, ['Mortgage EMI options', 'Property value', 'Bank %', 'Loan amount', 'Tenure (months)', 'EMI (approx.)', 'Tenure interest'])
  s.banks.forEach((b, i) => {
    const r = 21 + i
    const ref = `'${sheetName(i)}'!`
    put(calc, `B${r}`, b.name)
    put(calc, `C${r}`, f('C4', s.propertyValueAed), MONEY)
    put(calc, `D${r}`, f('D9', s.bankPct / 100), PCT)
    put(calc, `E${r}`, f('C9*D9+C10*D10+C11*D11', costs.loanAed), MONEY)
    put(calc, `F${r}`, b.tenorMonths, '0', true)
    put(calc, `G${r}`, f(`${ref}C${FIRST}`, banks[i]!.firstEmiAed), MONEY)
    put(calc, `H${r}`, f(`SUM(${ref}F${FIRST}:F${LAST})`, banks[i]!.totalInterestAed), MONEY)
  })
  bold(calc, 'B25', 'Notes:')
  s.notes.filter(n => n.trim()).forEach((n, i) => put(calc, `B${26 + i}`, `${i + 1}. ${n}`))
  applyExcelPrintHeaderFooter(calc, { title, colCount: 8 })

  // ---- One sheet for each bank ----
  s.banks.forEach((b, i) => {
    const ws = wb.addWorksheet(sheetName(i), { views: [{ state: 'frozen', ySplit: 8 }] })
    ws.columns = [{ width: 10 }, { width: 13 }, { width: 22 }, { width: 16 }, { width: 22 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 24 }]
    bold(ws, 'A1', `${title} · ${b.name}`, 13)
    if (b.note.trim()) put(ws, 'C6', b.note)
    put(ws, 'C3', 'Loan amount')
    put(ws, 'D3', f(`Calculation!E${21 + i}`, costs.loanAed), MONEY)
    put(ws, 'E3', 'Fixed rate')
    put(ws, 'F3', b.fixedRatePct / 100, PCT, true)
    put(ws, 'C4', 'Loan tenor (months)')
    put(ws, 'D4', f(`Calculation!F${21 + i}`, b.tenorMonths), '0')
    put(ws, 'E4', 'Fixed period (months)')
    put(ws, 'F4', b.fixedMonths, '0', true)
    put(ws, 'C5', 'Life insurance a year')
    put(ws, 'D5', b.lifeInsurancePct / 100, PCT, true)
    put(ws, 'E5', 'Variable rate')
    put(ws, 'F5', b.variableRatePct / 100, PCT, true)
    ;['Period', 'Interest rate', 'Total EMI', 'EMI', 'Life insurance a month', 'Interest', 'Principal', 'Balance', 'Lump sum (lowers the EMI)'].forEach(
      (l, c) => put(ws, `${String.fromCharCode(65 + c)}8`, l),
    )
    styleExcelCorporateTableHeader(ws.getRow(8), 9)
    put(ws, 'A9', 0)
    put(ws, 'H9', f('D3', costs.loanAed), MONEY)
    // Every line of the workbook gets its formulas, so a longer tenor typed in Excel fills by itself.
    for (let r = FIRST; r <= LAST; r++) {
      const row = banks[i]!.rows[r - FIRST]
      const line = (col: string, formula: string, result: number | undefined, fmt: string) =>
        put(ws, `${col}${r}`, f(`IF(A${r}="","",${formula})`, result ?? ''), fmt)
      put(ws, `A${r}`, f(`IF(ROWS(A$9:A${r})-1>D$4,"",ROWS(A$9:A${r})-1)`, row?.month ?? ''), '0')
      line('B', `IF(A${r}>$F$4,$F$5,$F$3)`, row && row.ratePct / 100, PCT)
      line('C', `D${r}+E${r}`, row?.totalEmi, MONEY)
      line('D', `-PMT(B${r}/12,COUNT(A${r}:$A$${LAST}),H${r - 1})`, row?.emi, MONEY)
      line('E', `H${r - 1}*($D$5/12)`, row?.lifeInsurance, MONEY)
      line('F', `B${r}*H${r - 1}/12`, row?.interest, MONEY)
      line('G', `D${r}-F${r}`, row?.principal, MONEY)
      line('H', `H${r - 1}-G${r}-I${r}`, row?.balance, MONEY)
      put(ws, `I${r}`, row?.lumpSum || null, MONEY, true)
    }
    applyExcelPrintHeaderFooter(ws, { title: `${title} · ${b.name}`, colCount: 9 })
    ws.pageSetup.printTitlesRow = '8:8'
    ws.pageSetup.printArea = `A1:I${FIRST + b.tenorMonths - 1}`
  })
  return Buffer.from(await wb.xlsx.writeBuffer())
}
