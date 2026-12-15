import fs from 'node:fs'
import path from 'node:path'
import type ExcelJS from 'exceljs'
import { BW_COMPANY_EMAIL, corporateFooterDetails } from '../../shared/corporate-footer'
import { publicSettings } from '../settings'

export interface ExcelLetterheadOptions {
  title: string
  subtitle?: string
  referenceCode?: string
  colCount: number
  watermarkText?: string
  footerNote?: string
  confidentialTag?: string
  landscape?: boolean
  showHeaderAddress?: boolean
  showHeaderContact?: boolean
}

const COLORS = {
  midnight: 'FF0A1424',
  emerald: 'FF167D62',
  gold: 'FFC69F42',
  goldTint: 'FFFDF8EB',
  softInk: 'FF516075',
  white: 'FFFFFFFF',
} as const

function safeDetails() {
  try {
    return corporateFooterDetails(publicSettings())
  } catch {
    return corporateFooterDetails({})
  }
}

export function resolveLogoPngPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'brand', 'logo.png'),
    path.resolve(process.cwd(), 'dist', 'web', 'brand', 'logo.png'),
  ]
  return candidates.find(p => fs.existsSync(p)) ?? null
}

/** Neutralizes spreadsheet formula injection (CWE-1236) on untrusted text cells. */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
}

export function sanitizeSpreadsheetRow(cells: unknown[]): unknown[] {
  return cells.map(sanitizeSpreadsheetCell)
}

export function applyExcelPrintHeaderFooter(ws: ExcelJS.Worksheet, opts: ExcelLetterheadOptions) {
  const details = safeDetails()
  const ref = opts.referenceCode ? `Ref: ${opts.referenceCode} | ` : ''
  const wm = opts.watermarkText || 'BETTERWAY MORTGAGES LLC — CONFIDENTIAL'

  ws.pageSetup = {
    paperSize: 9,
    orientation: opts.landscape !== false ? 'landscape' : 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.4, right: 0.4, top: 0.65, bottom: 0.7, header: 0.25, footer: 0.3 },
  }

  ws.headerFooter = {
    oddHeader: `&L&"IBM Plex Sans,Bold"&8&K0E6954${details.name}&C&"IBM Plex Sans,Bold"&8&K8A6518${wm}&R&"IBM Plex Sans"&8&K516075${opts.title}`,
    oddFooter: `&L&"IBM Plex Sans"&7.5&K516075${ref}${details.addressLine1}, ${details.addressLine2}&C&"IBM Plex Sans"&7.5&K0E6954${details.website} · ${details.phone}&R&"IBM Plex Sans,Bold"&7.5&K0A1424Page &P of &N`,
  }
}

export function applyExcelCorporateHeader(wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet, opts: ExcelLetterheadOptions) {
  const details = safeDetails()
  const cols = Math.max(2, opts.colCount)
  const lastCol = ws.getColumn(cols).letter
  const showAddr = opts.showHeaderAddress !== false
  const showContact = opts.showHeaderContact !== false

  const r1 = ws.addRow([`  ${details.name.toUpperCase()}`, '', ...Array(Math.max(0, cols - 2)).fill('')])
  r1.height = 24
  ws.mergeCells(`A${r1.number}:${lastCol}${r1.number}`)
  const c1 = ws.getCell(`A${r1.number}`)
  c1.font = { name: 'Calibri', size: 13, bold: true, color: { argb: COLORS.white } }
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.midnight } }
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 6 }

  const line2Parts = [
    showAddr ? `${details.addressLine1}, ${details.addressLine2}` : null,
    showContact ? `${details.phone} · ${BW_COMPANY_EMAIL} · ${details.website}` : null,
  ].filter(Boolean)

  if (line2Parts.length) {
    const r2 = ws.addRow([line2Parts.join('  |  ')])
    r2.height = 17
    ws.mergeCells(`A${r2.number}:${lastCol}${r2.number}`)
    const c2 = ws.getCell(`A${r2.number}`)
    c2.font = { name: 'Calibri', size: 9, color: { argb: COLORS.softInk } }
    c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.goldTint } }
    c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }
    c2.border = { bottom: { style: 'medium', color: { argb: COLORS.gold } } }
  }

  const r3 = ws.addRow([opts.title + (opts.referenceCode ? `   [${opts.referenceCode}]` : '')])
  r3.height = 20
  ws.mergeCells(`A${r3.number}:${lastCol}${r3.number}`)
  const c3 = ws.getCell(`A${r3.number}`)
  c3.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.emerald } }
  c3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }

  if (opts.confidentialTag || opts.subtitle) {
    const r4 = ws.addRow([opts.confidentialTag || opts.subtitle])
    r4.height = 16
    ws.mergeCells(`A${r4.number}:${lastCol}${r4.number}`)
    const c4 = ws.getCell(`A${r4.number}`)
    c4.font = { name: 'Calibri', size: 9, italic: true, color: { argb: COLORS.softInk } }
  }

  const logoPath = resolveLogoPngPath()
  if (logoPath) {
    try {
      const imgId = wb.addImage({ filename: logoPath, extension: 'png' })
      ws.addImage(imgId, { tl: { col: 0.1, row: 0.1 }, ext: { width: 28, height: 28 } })
    } catch {
      /* logo optional */
    }
  }

  applyExcelPrintHeaderFooter(ws, opts)
}

export function styleExcelCorporateTableHeader(row: ExcelJS.Row, colCount: number) {
  row.height = 22
  for (let i = 1; i <= colCount; i++) {
    const cell = row.getCell(i)
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.white } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.emerald } }
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.gold } },
      bottom: { style: 'medium', color: { argb: COLORS.gold } },
    }
  }
}

export function appendExcelCorporateFooter(ws: ExcelJS.Worksheet, opts: ExcelLetterheadOptions) {
  const details = safeDetails()
  const lastCol = ws.getColumn(Math.max(2, opts.colCount)).letter
  ws.addRow([])
  const f1 = ws.addRow([
    `${details.name} · DET Licence ${details.detLicence} · DUL ${details.dulNumber} · ${details.addressLine1}, ${details.addressLine2}`,
  ])
  ws.mergeCells(`A${f1.number}:${lastCol}${f1.number}`)
  const c = ws.getCell(`A${f1.number}`)
  c.font = { name: 'Calibri', size: 8.5, italic: true, color: { argb: COLORS.softInk } }
  c.border = { top: { style: 'thin', color: { argb: COLORS.gold } } }
}
