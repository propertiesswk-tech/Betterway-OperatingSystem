/**
 * HR desk helpers shared by the OS and the phone app (copied to mobile-native/src/lib/shared): leave dates,
 * slip totals and the shape of an HR document. No imports, so both sides can use it as it is.
 */
export const HR_DOCUMENT_KINDS = ['Salary certificate', 'Commission slip', 'Payslip'] as const
export type HrDocumentKind = (typeof HR_DOCUMENT_KINDS)[number]

export const LEAVE_TYPES = ['Annual', 'Sick', 'Unpaid', 'Maternity / paternity', 'Compassionate', 'Hajj', 'Public holiday swap'] as const

/** Where a leave request opens; also how the pop-ups recognise one. */
export const LEAVE_LINK_PREFIX = '/hr-desk?leave='
export const leaveIdFromLink = (link: string | null | undefined): number | null => {
  const m = /^\/hr-desk\?leave=(\d+)$/.exec(String(link ?? ''))
  return m ? Number(m[1]) : null
}

export interface HrDocumentSection {
  id: string
  title: string
  type: 'kv' | 'table' | 'bullets'
  kv?: Array<{ label: string; value: string }>
  headers?: string[]
  rows?: string[][]
  bullets?: string[]
}

/** The shape both preview studios open. `audience: 'staff'` drops the client and advisor wording. */
export interface HrDocument {
  audience: 'staff'
  title: string
  subtitle: string
  docCategory: string
  referenceCode: string
  issueDate: string
  clientName: string
  advisorName: string
  advisorTitle: string
  advisorEmail: string
  executiveSummary: string
  disclaimerText: string
  footerNote: string
  showSignatureBlock: true
  blindModeSupported: false
  blindMode: false
  bankAliases: Record<string, string>
  metrics: Array<{ label: string; value: string; hint?: string }>
  sections: HrDocumentSection[]
  csvExport: { filename: string; headers: string[]; rows: Array<Array<string | number>> }
}

export interface CommissionLine {
  reference: string
  description: string
  date: string
  loanAed: number
  splitPct: number | null
  amountAed: number
  status: string
}

export const aed = (n: number): string =>
  `${n < 0 ? '- ' : ''}AED ${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function longDate(iso: string): string {
  const at = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(at.getTime())) return iso
  return at.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export const monthlySalaryAed = (i: { basicAed: number; housingAed: number; transportAed: number; otherAed: number }): number =>
  round2(i.basicAed + i.housingAed + i.transportAed + i.otherAed)

export function commissionSlipTotals(i: { lines: Array<Pick<CommissionLine, 'amountAed' | 'status'>>; adjustments: Array<{ amountAed: number }> }) {
  const commission = round2(i.lines.reduce((s, l) => s + l.amountAed, 0))
  const additions = round2(i.adjustments.reduce((s, a) => s + Math.max(0, a.amountAed), 0))
  const deductions = round2(i.adjustments.reduce((s, a) => s + Math.min(0, a.amountAed), 0))
  const paid = round2(i.lines.filter((l) => l.status === 'Paid').reduce((s, l) => s + l.amountAed, 0))
  return { commission, additions, deductions, net: round2(commission + additions + deductions), paid }
}

const DAY = 86_400_000
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

export const isIsoDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(at(v)) && new Date(at(v)).toISOString().slice(0, 10) === v

/** Calendar days, both ends counted. */
export const leaveDays = (from: string, to: string): number => Math.round((at(to) - at(from)) / DAY) + 1

/** The part of a leave that falls inside one calendar year. */
export function leaveDaysInYear(from: string, to: string, year: number): number {
  const start = from > `${year}-01-01` ? from : `${year}-01-01`
  const end = to < `${year}-12-31` ? to : `${year}-12-31`
  return start > end ? 0 : leaveDays(start, end)
}
