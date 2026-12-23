/**
 * HR documents the office issues to staff: salary certificates, commission slips and payslips. The server builds the document
 * once, stores it under its number, and the OS and the phone app both open that same copy.
 */
import { BW_COMPANY_NAME, BW_DET_LICENCE } from './corporate-footer'
import { aed, commissionSlipTotals, longDate, monthlySalaryAed, type CommissionLine, type HrDocument } from './hr-desk'

import { salaryOf, type SalaryLine } from './salary'

export * from './hr-desk'

export interface HrIssuer {
  name: string
  title: string
  email: string
}

export interface SalaryCertificateInput {
  reference: string
  issueDate: string
  employeeName: string
  employeeNo: string
  designation: string
  joinDate?: string
  nationality?: string
  passportNo?: string
  emiratesId?: string
  basicAed: number
  housingAed: number
  transportAed: number
  otherAed: number
  bankName?: string
  iban?: string
  addressedTo?: string
  purpose?: string
}

export interface CommissionSlipInput {
  reference: string
  issueDate: string
  employeeName: string
  employeeNo: string
  designation: string
  periodFrom: string
  periodTo: string
  lines: CommissionLine[]
  /** Additions are positive, deductions negative. */
  adjustments: Array<{ label: string; amountAed: number }>
  note?: string
}

const known = (rows: Array<[string, string | undefined]>) =>
  rows.filter((r): r is [string, string] => Boolean(r[1]?.trim())).map(([label, value]) => ({ label, value }))

function shell(reference: string, issueDate: string, issuer: HrIssuer) {
  return {
    audience: 'staff' as const,
    docCategory: 'HUMAN RESOURCES',
    referenceCode: reference,
    issueDate: longDate(issueDate),
    clientName: '',
    advisorName: issuer.name,
    advisorTitle: issuer.title,
    advisorEmail: issuer.email,
    showSignatureBlock: true as const,
    blindModeSupported: false as const,
    blindMode: false as const,
    bankAliases: {},
    footerNote: `${BW_COMPANY_NAME} · DET ${BW_DET_LICENCE} · Human Resources`,
  }
}

export function buildSalaryCertificate(i: SalaryCertificateInput, issuer: HrIssuer): HrDocument {
  const total = monthlySalaryAed(i)
  const identity = [i.passportNo && `passport number ${i.passportNo}`, i.emiratesId && `Emirates ID ${i.emiratesId}`].filter(Boolean).join(' and ')
  const statement = [
    `This is to certify that ${i.employeeName}${identity ? `, holder of ${identity},` : ''} is employed by ${BW_COMPANY_NAME}`,
    `${i.designation ? ` as ${i.designation}` : ''}${i.joinDate ? ` since ${longDate(i.joinDate)}` : ''}.`,
    ` The current total monthly salary is ${aed(total)}.`,
  ].join('')
  const earnings: Array<[string, number]> = [
    ['Basic salary', i.basicAed],
    ['Housing allowance', i.housingAed],
    ['Transport allowance', i.transportAed],
    ['Other allowances', i.otherAed],
  ]
  const rows = earnings.filter(([label, v]) => v > 0 || label === 'Basic salary').map(([label, v]) => [label, aed(v)])
  return {
    ...shell(i.reference, i.issueDate, issuer),
    title: 'Salary Certificate',
    subtitle: i.addressedTo?.trim() || 'To whom it may concern',
    executiveSummary: statement,
    disclaimerText:
      'This certificate is issued at the request of the employee, without any liability on the company or its signatories. It is not a guarantee of any loan or facility.',
    metrics: [],
    sections: [
      {
        id: 'employee',
        title: 'Employee details',
        type: 'kv',
        kv: known([
          ['Full name', i.employeeName],
          ['Employee number', i.employeeNo],
          ['Designation', i.designation],
          ['Date of joining', i.joinDate ? longDate(i.joinDate) : undefined],
          ['Nationality', i.nationality],
          ['Passport number', i.passportNo],
          ['Emirates ID', i.emiratesId],
          ['Salary bank', i.bankName],
          ['Salary IBAN', i.iban],
          ['Purpose', i.purpose],
        ]),
      },
      { id: 'salary', title: 'Monthly salary', type: 'table', headers: ['Component', 'Amount per month'], rows: [...rows, ['Total monthly salary', aed(total)]] },
    ],
    csvExport: {
      filename: `${i.reference}.csv`,
      headers: ['Component', 'AED per month'],
      rows: [...earnings.map(([label, v]) => [label, v]), ['Total monthly salary', total]],
    },
  }
}

export function buildCommissionSlip(i: CommissionSlipInput, issuer: HrIssuer): HrDocument {
  const t = commissionSlipTotals(i)
  const period = `${longDate(i.periodFrom)} to ${longDate(i.periodTo)}`
  const summary: string[][] = [
    ['Commission for the period', aed(t.commission)],
    ...i.adjustments.map((a) => [a.label, aed(a.amountAed)]),
    ['Net commission', aed(t.net)],
  ]
  const headers = ['Reference', 'Case', 'Date', 'Loan', 'Share', 'Commission', 'Status']
  const rows = i.lines.map((l) => [l.reference, l.description, l.date ? longDate(l.date) : '', l.loanAed > 0 ? aed(l.loanAed) : '', l.splitPct == null ? '' : `${l.splitPct}%`, aed(l.amountAed), l.status])
  return {
    ...shell(i.reference, i.issueDate, issuer),
    title: 'Commission Slip',
    subtitle: `${i.employeeName} · ${period}`,
    executiveSummary: `Commission statement for ${i.employeeName}${i.designation ? `, ${i.designation}` : ''}, for the period ${period}. Net commission: ${aed(t.net)}.${i.note?.trim() ? ` ${i.note.trim()}` : ''}`,
    disclaimerText: 'Confidential between the company and the named employee. Amounts follow the company commission records on the issue date. Tell HR within 7 days if a line looks wrong.',
    metrics: [
      { label: 'Commission', value: aed(t.commission), hint: `${i.lines.length} ${i.lines.length === 1 ? 'case' : 'cases'}` },
      { label: 'Net commission', value: aed(t.net), hint: 'After additions and deductions' },
      { label: 'Already marked paid', value: aed(t.paid), hint: 'Included in the commission above' },
    ],
    sections: [
      { id: 'employee', title: 'Employee details', type: 'kv', kv: known([['Full name', i.employeeName], ['Employee number', i.employeeNo], ['Designation', i.designation], ['Period', period]]) },
      ...(rows.length ? [{ id: 'cases', title: 'Commission by case', type: 'table' as const, headers, rows }] : []),
      { id: 'summary', title: 'Summary', type: 'table', headers: ['Item', 'Amount'], rows: summary },
    ],
    csvExport: { filename: `${i.reference}.csv`, headers, rows },
  }
}

export interface PayslipInput {
  reference: string
  issueDate: string
  /** "December 2026". */
  month: string
  employeeName: string
  employeeNo: string
  designation: string
  basicAed: number
  housingAed: number
  transportAed: number
  otherAed: number
  workingDays: number
  daysNotPaid: number
  daysWhy: string
  lines: SalaryLine[]
  method: string
  paidOn: string
  bankReference: string
  iban: string
}

export function buildPayslip(i: PayslipInput, issuer: HrIssuer): HrDocument {
  const f = salaryOf(i, i.workingDays, i.daysNotPaid, i.lines)
  const parts: Array<[string, number]> = [
    ['Basic salary', i.basicAed],
    ['Housing allowance', i.housingAed],
    ['Transport allowance', i.transportAed],
    ['Other allowances', i.otherAed],
  ]
  const items: Array<[string, number]> = [
    ...parts.filter(([label, v]) => v > 0 || label === 'Basic salary'),
    ...i.lines.filter((l) => l.amountAed > 0).map((l): [string, number] => [l.label, l.amountAed]),
    ...(f.attendance ? [[`Days not paid: ${i.daysNotPaid} × ${aed(f.dayPay)}${i.daysWhy ? ` (${i.daysWhy})` : ''}`, -f.attendance] as [string, number]] : []),
    ...i.lines.filter((l) => l.amountAed < 0).map((l): [string, number] => [l.label, l.amountAed]),
    ['Paid to you', f.net],
  ]
  const account = i.iban.replace(/\s+/g, '')
  return {
    ...shell(i.reference, i.issueDate, issuer),
    title: 'Payslip',
    subtitle: `${i.employeeName} · ${i.month}`,
    executiveSummary: `Salary of ${i.employeeName}${i.designation ? `, ${i.designation}` : ''}, for ${i.month}. Paid: ${aed(f.net)} on ${longDate(i.paidOn)}.`,
    disclaimerText: 'Confidential between the company and the named employee. Days follow the attendance sheet of the month. Tell HR within 7 days if a line looks wrong.',
    metrics: [
      { label: 'Monthly salary', value: aed(f.gross), hint: `${i.workingDays} working days` },
      { label: 'Added', value: aed(f.additions) },
      { label: 'Taken off', value: aed(Math.round((f.attendance + f.deductions) * 100) / 100), hint: i.daysNotPaid ? `${i.daysNotPaid} days not paid` : 'No days taken off' },
      { label: 'Paid to you', value: aed(f.net) },
    ],
    sections: [
      {
        id: 'employee',
        title: 'Employee details',
        type: 'kv',
        kv: known([
          ['Full name', i.employeeName],
          ['Employee number', i.employeeNo],
          ['Designation', i.designation],
          ['Month', i.month],
          ['Paid on', longDate(i.paidOn)],
          ['Paid by', i.method],
          ['Bank reference', i.bankReference],
          ['Account', account ? `IBAN ending ${account.slice(-4)}` : undefined],
        ]),
      },
      { id: 'salary', title: 'Salary of the month', type: 'table', headers: ['Item', 'Amount'], rows: items.map(([label, v]) => [label, aed(v)]) },
    ],
    csvExport: { filename: `${i.reference}.csv`, headers: ['Item', 'AED'], rows: items.map(([label, v]) => [label, v]) },
  }
}
