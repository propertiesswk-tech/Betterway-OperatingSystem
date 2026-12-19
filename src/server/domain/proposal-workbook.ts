import ExcelJS from 'exceljs'
import {
  calculateProposal,
  describeOptionTerms,
  LOAN_PROFILE_LABELS,
  PROPOSAL_DOCUMENTS,
  type BankOptionResult,
  type ProposalInput,
} from '../../shared/mortgage/proposal-sheet'
import {
  appendExcelCorporateFooter,
  applyExcelCorporateHeader,
  applyExcelPrintHeaderFooter,
  sanitizeSpreadsheetRow,
  styleExcelCorporateTableHeader,
} from './excel-letterhead'

const MONEY = '#,##0.00'
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

function addRow(
  ws: ExcelJS.Worksheet,
  cells: unknown[],
  opts: { bold?: boolean; section?: boolean; money?: boolean } = {},
) {
  const row = ws.addRow(sanitizeSpreadsheetRow(cells))
  if (opts.bold) row.font = { bold: true, size: 10.5 }
  if (opts.section) {
    row.font = { bold: true, size: 10.5, color: { argb: 'FF167D62' } }
    row.eachCell(c => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F5F1' } }
      c.border = { bottom: { style: 'thin', color: { argb: 'FFC69F42' } } }
    })
  }
  if (opts.money) row.eachCell((c, i) => i > 1 && typeof c.value === 'number' && (c.numFmt = MONEY))
  row.alignment = { vertical: 'top', wrapText: true }
  return row
}

function maskTextWithAliases(raw: string, hideBankNames: boolean, bankAliases: Record<string, string>): string {
  if (!hideBankNames || !raw) return raw
  let out = raw
  for (const [k, v] of Object.entries(bankAliases).sort((a, b) => b[0].length - a[0].length)) {
    if (!k.trim() || !v.trim()) continue
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\b${esc}\\b`, 'gi'), v)
  }
  return out
}

export async function buildProposalWorkbook(
  meta: {
    clientName: string
    leadRef?: string
    advisorName: string
    emirate: string
    mortgageType: string
    hideBankNames?: boolean
    bankAliases?: Record<string, string>
    includeLongTermSummary?: boolean
    showHeaderAddress?: boolean
    showHeaderContact?: boolean
  },
  input: ProposalInput,
): Promise<Buffer> {
  const result = calculateProposal(input)
  if (!result.ready) throw new Error(result.problems.join(' '))
  const options = result.outcomes.map(o => (o?.ok ? o.result : null)).filter((r): r is BankOptionResult => Boolean(r))
  const hideBanks = Boolean(meta.hideBankNames)
  const includeLongTerm = meta.includeLongTermSummary !== false
  const dubaiYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(new Date()).slice(0, 4)
  const refCode = meta.leadRef?.trim() || `BW-PROP-${dubaiYear}-${String(Date.now()).slice(-4)}`

  const aliasMap: Record<string, string> = { ...(meta.bankAliases ?? {}) }
  options.forEach((r, i) => {
    const fallbackAlias = `UAE Partner Bank ${OPTION_LETTERS[i] ?? i + 1}`
    if (!aliasMap[r.bank.name]) aliasMap[r.bank.name] = fallbackAlias
    if (!aliasMap[r.bank.code]) aliasMap[r.bank.code] = `Bank ${OPTION_LETTERS[i] ?? i + 1}`
  })
  const displayBank = (r: BankOptionResult, i: number) =>
    hideBanks ? meta.bankAliases?.[r.bank.name] || `UAE Partner Bank ${OPTION_LETTERS[i] ?? i + 1}` : r.bank.name
  const scrub = (s: string) => maskTextWithAliases(s, hideBanks, aliasMap)

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Betterway Mortgage Broker L.L.C'
  wb.created = new Date()

  const proposalCols = Math.max(2, options.length + 1)
  const ws = wb.addWorksheet('Proposal')
  ws.columns = [{ width: 34 }, ...options.map(() => ({ width: 40 }))]

  applyExcelCorporateHeader(wb, ws, {
    showHeaderAddress: meta.showHeaderAddress,
    showHeaderContact: meta.showHeaderContact,
    title: 'UAE Mortgage Proposal',
    subtitle: `Client: ${meta.clientName} · Advisor: ${meta.advisorName}`,
    referenceCode: refCode,
    colCount: proposalCols,
    watermarkText: hideBanks ? 'BETTERWAY MORTGAGES LLC — BLIND PROPOSAL' : 'BETTERWAY MORTGAGES LLC',
    confidentialTag: hideBanks
      ? 'OFFICIAL CORPORATE PROPOSAL · PARTNER BANK NAMES MASKED PRIOR TO MANDATE CONFIRMATION'
      : undefined,
  })

  if (meta.leadRef?.trim()) addRow(ws, ['Permanent Ref #', meta.leadRef.trim()], { bold: true })
  addRow(ws, ['Client', meta.clientName])
  addRow(ws, ['Date', new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai' })])
  addRow(ws, ['Advisor', meta.advisorName])
  addRow(ws, ['Property value', input.propertyValueAed], { money: true })
  addRow(ws, ['Employment / residency', `${input.employment} · ${input.residency}`])
  addRow(ws, ['Transaction / location', `${input.transactionType} · ${meta.emirate} · ${meta.mortgageType}`])
  if (hideBanks) addRow(ws, ['Confidentiality', 'Partner bank names hidden prior to mandate confirmation'])
  addRow(ws, [])

  const line = (label: string, fn: (r: BankOptionResult, i: number) => unknown, o: { bold?: boolean; money?: boolean } = {}) =>
    addRow(ws, [label, ...options.map((r, i) => fn(r, i))], o)

  const headerRow = line('Lender / Option', (r, i) => displayBank(r, i), { bold: true })
  styleExcelCorporateTableHeader(headerRow, proposalCols)
  line('Loan profile', r => LOAN_PROFILE_LABELS[r.input.loanProfile])
  line('Finance %', r => `${r.input.financePct}%`)
  line('Loan amount', r => r.loanAmountAed, { money: true })
  line('Tenure (months)', r => r.input.tenureMonths)
  line('Fixed rate', r => `${r.input.fixedRatePct}% for ${r.input.fixedMonths} months`)
  line('Follow-on rate', r => (r.input.fixedMonths < r.input.tenureMonths ? `${r.input.followOnRatePct}%` : 'n/a'))
  line('EMI', r => r.first.emi, { money: true })
  line('Life insurance (monthly)', r => r.first.lifeInsurance, { money: true })
  line('Property insurance (monthly)', r => r.first.propertyInsurance, { money: true })
  line('Total monthly payment', r => r.first.total, { bold: true, money: true })
  if (input.otherLoanEmiAed > 0) line('Incl. other loan EMI', r => r.withOtherLoan, { money: true })
  addRow(ws, [])
  addRow(ws, ['Upfront cost'], { section: true })

  const keys: { key: string; label: string }[] = []
  for (const r of options) for (const l of r.costLines) if (!keys.some(k => k.key === l.key)) keys.push({ key: l.key, label: l.label })
  for (const k of keys) line(k.label, r => r.costLines.find(l => l.key === k.key)?.amountAed ?? '', { money: true })
  line('Total paid by customer', r => r.customerPaysAed, { bold: true, money: true })
  line('Paid by bank (loan)', r => r.bankPaysAed, { money: true })

  if (includeLongTerm) {
    addRow(ws, [])
    addRow(ws, ['Optional long-term tenure summary'], { section: true })
    line('After fixed period', r =>
      r.afterFixed
        ? `${r.afterFixed.total.toFixed(2)} from month ${r.afterFixed.month}`
        : r.input.fixedMonths < r.input.tenureMonths && r.schedule.length <= r.input.fixedMonths
          ? `Loan settled in month ${r.schedule.length}`
          : 'Fixed for full tenure',
    )
    line('Total interest over tenure', r => r.totals.interest, { money: true })
  }

  addRow(ws, [])
  addRow(ws, ['Lender terms as quoted'], { section: true })
  // Written from the figures used above, so an edited rate or fee is never contradicted by the rate sheet's text.
  line('Rate terms', r => scrub(describeOptionTerms(r).rate))
  line('Follow-on rate', r => scrub(describeOptionTerms(r).followOn))
  line('Processing fee', r => scrub(describeOptionTerms(r).processing))
  line('Valuation fee', r => scrub(describeOptionTerms(r).valuation))
  line('Life insurance', r => scrub(describeOptionTerms(r).lifeInsurance))
  line('Property insurance', r => scrub(describeOptionTerms(r).propertyInsurance))
  line('Early settlement', r => scrub(r.bank.earlySettlementText))
  line('Partial payment', r => scrub(r.bank.partialPaymentText))

  appendExcelCorporateFooter(ws, { title: 'UAE Mortgage Proposal', referenceCode: refCode, colCount: proposalCols })

  options.forEach((r, i) => {
    const tabCode = hideBanks ? `Bank ${OPTION_LETTERS[i] ?? i + 1}` : r.bank.code
    const s = wb.addWorksheet(`Option ${i + 1} - ${tabCode}`.slice(0, 31))
    s.columns = [10, 9, 16, 16, 16, 16, 14, 14, 14, 16, 18].map(width => ({ width }))
    const shRow = addRow(
      s,
      [
        'Month',
        'Rate %',
        'Opening balance',
        'EMI',
        'Interest',
        'Principal',
        'Part payment',
        'Life ins.',
        'Property ins.',
        'Total monthly',
        'Closing balance',
      ],
      { bold: true },
    )
    styleExcelCorporateTableHeader(shRow, 11)
    for (const m of r.schedule) {
      const row = addRow(s, [
        m.month,
        m.ratePct,
        m.openingBalance,
        m.emi,
        m.interest,
        m.principal,
        m.partPayment,
        m.lifeInsurance,
        m.propertyInsurance,
        m.totalMonthly,
        m.closingBalance,
      ])
      for (let c = 3; c <= 11; c++) row.getCell(c).numFmt = MONEY
    }
    s.views = [{ state: 'frozen', ySplit: 1 }]
    applyExcelPrintHeaderFooter(s, {
      title: `Repayment Schedule — ${displayBank(r, i)}`,
      referenceCode: refCode,
      colCount: 11,
      watermarkText: hideBanks ? 'BETTERWAY MORTGAGES LLC — BLIND PROPOSAL' : 'BETTERWAY MORTGAGES LLC',
    })
  })

  const ds = wb.addWorksheet('Documents')
  ds.columns = [{ width: 32 }, { width: 62 }]
  applyExcelCorporateHeader(wb, ds, {
    showHeaderAddress: meta.showHeaderAddress,
    showHeaderContact: meta.showHeaderContact,
    title: `Documents Required (${input.employment})`,
    subtitle: `Client: ${meta.clientName}`,
    referenceCode: refCode,
    colCount: 2,
    landscape: false,
  })
  const docHdr = addRow(ds, ['Item #', `Required Documentation — ${input.employment}`], { bold: true })
  styleExcelCorporateTableHeader(docHdr, 2)
  PROPOSAL_DOCUMENTS[input.employment].forEach((d, n) => addRow(ds, [`${n + 1}`, d]))
  appendExcelCorporateFooter(ds, { title: 'Documents Required', referenceCode: refCode, colCount: 2 })

  return Buffer.from(await wb.xlsx.writeBuffer())
}
