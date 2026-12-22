/**
 * The company's fixed UAE deadlines, worked out from its own settings. Each says what the date rests on, so whoever
 * files can check it. Rules checked in December 2026:
 * - Wages: due on the first day of each month for the month before (Ministerial Resolution 340 of 2026, from 1 June 2026).
 * - VAT: return and payment within 28 days after the tax period ends.
 * - Corporate tax: return and payment within 9 months after the financial year ends (Federal Decree-Law 47 of 2022).
 * - E-invoicing: Ministerial Decision 244 of 2025 as amended by Ministerial Decision 66 of 2026.
 */
export interface ComplianceDate {
  code: string
  title: string
  authority: string
  frequency: string
  nextDate: string
  basis: string
  link?: string
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)

export function statutoryDates(
  today: string,
  s: { licenceExpiry: string; vatRegistered: boolean; vatFrequency: string; yearEnd: string; revenueOver50m: boolean },
): ComplianceDate[] {
  const [y, m, d] = today.split('-').map(Number)
  const out: ComplianceDate[] = []

  if (s.licenceExpiry)
    out.push({ code: 'licence', title: 'Dubai trade licence: renew before it expires', authority: 'Dubai DET', frequency: 'Every year', nextDate: s.licenceExpiry.slice(0, 10), basis: 'The expiry date in Settings.' })

  out.push({
    code: 'wages',
    title: 'Pay salaries through the Wage Protection System',
    authority: 'MOHRE',
    frequency: 'Every month',
    nextDate: d === 1 ? today : iso(y, m + 1, 1),
    basis: 'Wages are due on the first day of the month for the month before. At least 85% of total wages must be paid by that day.',
  })

  if (s.vatRegistered) {
    const months = /month/i.test(s.vatFrequency) ? 1 : 3
    // The first period whose deadline (28 days after its end) is still ahead.
    for (let k = -4; k <= 4; k++) {
      const periodEnd = (Math.ceil(m / months) + k) * months
      const due = iso(y, periodEnd + 1, 28)
      if (due < today) continue
      const end = iso(y, periodEnd + 1, 0)
      out.push({ code: 'vat', title: 'VAT return and payment', authority: 'Federal Tax Authority', frequency: months === 1 ? 'Every month' : 'Every 3 months', nextDate: due, basis: `28 days after the tax period that ends on ${end}. Your exact tax periods are on your VAT certificate.` })
      break
    }
  }

  const [ym, yd] = (/^\d{2}-\d{2}$/.test(s.yearEnd) ? s.yearEnd : '12-31').split('-').map(Number)
  for (let year = y - 1; year <= y + 1; year++) {
    // The last day of the ninth month after the year end; a year end inside a month keeps its day.
    const lastOfMonth = yd >= new Date(Date.UTC(year, ym, 0)).getUTCDate()
    const due = lastOfMonth ? iso(year, ym + 10, 0) : iso(year, ym + 9, yd)
    if (due < today) continue
    out.push({ code: 'corporate-tax', title: 'Corporate tax return and payment', authority: 'Federal Tax Authority', frequency: 'Every year', nextDate: due, basis: `9 months after the financial year that ends on ${iso(year, ym, yd)}. The company must also be registered for corporate tax.` })
    break
  }

  const steps: Array<[string, string]> = s.revenueOver50m
    ? [['Appoint an accredited e-invoicing provider', '2026-10-30'], ['E-invoicing goes live', '2027-01-01']]
    : [['Appoint an accredited e-invoicing provider', '2027-03-31'], ['E-invoicing goes live', '2027-07-01']]
  steps.forEach(([title, date], i) => {
    // An appointment date that has passed still matters until e-invoicing is live.
    if (date >= today || (i === 0 && steps[1][1] >= today))
      out.push({ code: `e-invoice-${i + 1}`, title, authority: 'Ministry of Finance', frequency: 'Once', nextDate: date, basis: s.revenueOver50m ? 'For businesses with yearly revenue of AED 50 million or more.' : 'For businesses with yearly revenue below AED 50 million.' })
  })
  return out
}
