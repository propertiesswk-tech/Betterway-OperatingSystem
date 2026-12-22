/**
 * UAE rules the system applies by itself: marketing call hours and limits, do-not-call numbers, and the compliance calendar.
 */
import assert from 'node:assert/strict'
import { marketingBlock, withinMarketingHours } from '../src/shared/calling-rules'
import { statutoryDates } from '../src/shared/compliance-dates'
import { generateGoAmlXml } from '../src/shared/mortgage/statutory'

// ---- marketing calls: 9 am to 6 pm in Dubai (UTC+4)
assert.equal(withinMarketingHours(new Date('2026-12-22T04:59:00Z')), false, '08:59 in Dubai')
assert.equal(withinMarketingHours(new Date('2026-12-22T05:00:00Z')), true, '09:00 in Dubai')
assert.equal(withinMarketingHours(new Date('2026-12-22T13:59:00Z')), true, '17:59 in Dubai')
assert.equal(withinMarketingHours(new Date('2026-12-22T14:00:00Z')), false, '18:00 in Dubai')

const now = new Date('2026-12-22T08:00:00Z')
const base = { channel: 'call' as const, status: 'no_answer', doNotContact: false, recentCalls: [] as Date[], now }
assert.equal(marketingBlock(base), '')
assert.match(marketingBlock({ ...base, doNotContact: true }), /asked us not to call/)
assert.match(marketingBlock({ ...base, status: 'dnc' }), /asked us not to call/)
assert.match(marketingBlock({ ...base, status: 'not_interested', channel: 'message' }), /said no/)
assert.match(marketingBlock({ ...base, recentCalls: [new Date('2026-12-22T06:00:00Z')] }), /already called today/)
assert.equal(marketingBlock({ ...base, recentCalls: [new Date('2026-12-21T06:00:00Z')] }), '')
assert.match(marketingBlock({ ...base, recentCalls: [new Date('2026-12-18T06:00:00Z'), new Date('2026-12-20T06:00:00Z')] }), /twice this week/)
assert.equal(marketingBlock({ ...base, recentCalls: [new Date('2026-12-10T06:00:00Z'), new Date('2026-12-12T06:00:00Z')] }), '', 'older calls do not count')
assert.equal(marketingBlock({ ...base, status: 'callback', recentCalls: [new Date('2026-12-22T06:00:00Z')] }), '', 'they asked for the call back')
assert.match(marketingBlock({ ...base, status: 'callback', now: new Date('2026-12-22T16:00:00Z') }), /9 am to 6 pm/)

// ---- compliance calendar
const s = { licenceExpiry: '2027-05-31', vatRegistered: true, vatFrequency: 'Quarterly', yearEnd: '12-31', revenueOver50m: false }
const on = (today: string, over: Partial<typeof s> = {}) => Object.fromEntries(statutoryDates(today, { ...s, ...over }).map((d) => [d.code, d.nextDate]))
assert.deepEqual(on('2026-12-22'), { licence: '2027-05-31', wages: '2027-01-01', vat: '2027-01-28', 'corporate-tax': '2027-09-30', 'e-invoice-1': '2027-03-31', 'e-invoice-2': '2027-07-01' })
assert.equal(on('2027-01-01').wages, '2027-01-01', 'due today')
assert.equal(on('2027-01-28').vat, '2027-01-28')
assert.equal(on('2027-01-29').vat, '2027-04-28')
assert.equal(on('2026-12-22', { vatFrequency: 'Monthly' }).vat, '2026-12-28')
assert.equal(on('2026-12-29', { vatFrequency: 'Monthly' }).vat, '2027-01-28')
assert.equal(on('2026-09-30')['corporate-tax'], '2026-09-30')
assert.equal(on('2026-10-01', { yearEnd: '06-30' })['corporate-tax'], '2027-03-31')
assert.equal('vat' in on('2026-12-22', { vatRegistered: false }), false)
assert.deepEqual([on('2026-12-22', { revenueOver50m: true })['e-invoice-1'], on('2026-12-22', { revenueOver50m: true })['e-invoice-2']], ['2026-10-30', '2027-01-01'], 'a missed appointment date stays until go-live')
assert.equal('e-invoice-1' in on('2027-08-01'), false)

// ---- the goAML file is a draft and says so
const draft = generateGoAmlXml({ reportId: 'AML-1', subjectName: 'A & B', reason: 'x', reportType: 'SAR – Suspicious Activity Report' })
assert.ok(draft.includes('DRAFT') && draft.includes('<report_code>SAR</report_code>') && draft.includes('A &amp; B') && draft.includes('ENTER THE GOAML ENTITY NUMBER'))

console.log('UAE compliance rules tests passed')
