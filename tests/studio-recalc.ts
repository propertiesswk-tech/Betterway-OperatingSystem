import assert from 'node:assert/strict'
import { captureCalcBase, recalcSections, lookupBoundValue, type RecalcSection } from '../src/shared/studio-recalc'

const open = (s: RecalcSection): RecalcSection => ({ ...s, calcBase: captureCalcBase(s), hiddenKvRows: [], manualCells: [] })

// Cash table as the eligibility preview builds it.
const cash = open({
  id: 'handover-cash',
  type: 'kv',
  calc: {
    total: 'Total Cash Required',
    exclude: ['Property Value', 'Recommended Mortgage Loan'],
    pct: [{ row: 'DLD fee (4% of property value + AED 580)', of: 'Property Value', fixed: 580 }],
    diff: [{ row: 'Down Payment Required', a: 'Property Value', b: 'Recommended Mortgage Loan' }],
  },
  kv: [
    { label: 'Property Value', value: 'AED 3,000,000' },
    { label: 'Recommended Mortgage Loan', value: 'AED 2,400,000' },
    { label: 'Down Payment Required', value: 'AED 600,000' },
    { label: 'DLD fee (4% of property value + AED 580)', value: 'AED 120,580' },
    { label: 'Valuation fee (Bank valuation fee)', value: 'AED 3,150' },
    { label: 'Total Cash Required', value: 'AED 723,730' },
  ],
})

// 1) Hiding a fee removes it from the total.
let [s1] = recalcSections([{ ...cash, hiddenKvRows: [4] }], [cash])
assert.equal(s1!.kv![5]!.value, 'AED 720,580')

// 2) Editing the price moves the DLD fee, the down payment and the total.
const edited = { ...cash, kv: cash.kv!.map((r, i) => (i === 0 ? { ...r, value: 'AED 3,500,000' } : r)) }
let [s2] = recalcSections([edited], [cash])
assert.equal(s2!.kv![2]!.value, 'AED 1,100,000') // 3.5M − 2.4M
assert.equal(s2!.kv![3]!.value, 'AED 140,580') // 4% of 3.5M + 580
assert.equal(s2!.kv![5]!.value, 'AED 1,243,730') // 1,100,000 + 140,580 + 3,150

// 3) A derived cell typed over stays as typed.
const typed = { ...s2!, kv: s2!.kv!.map((r, i) => (i === 3 ? { ...r, value: 'AED 100,000' } : r)) }
let [s3] = recalcSections([typed], [s2!])
assert.equal(s3!.kv![3]!.value, 'AED 100,000')
assert.equal(s3!.kv![5]!.value, 'AED 1,203,150')
assert.equal(lookupBoundValue([s3!], { section: 'handover-cash', row: 'Total Cash Required' }), 'AED 1,203,150')

// 4) Table totals per bank column keep the cell's suffix text.
const fees = open({
  id: 'closing-costs',
  type: 'table',
  calc: { total: 'Total Upfront Cash' },
  hiddenRows: [],
  rows: [
    ['DLD fee', 'AED 120,580 — 4% of property value', 'AED 120,580 — 4% of property value'],
    ['Valuation fee', 'AED 3,150 — Bank valuation fee', 'AED 2,625 — Bank valuation fee'],
    ['Total Upfront Cash', 'AED 123,730', 'AED 123,205'],
  ],
})
let [t1] = recalcSections([{ ...fees, hiddenRows: [1] }], [fees])
assert.deepEqual(t1!.rows![2], ['Total Upfront Cash', 'AED 120,580', 'AED 120,580'])
assert.equal(t1!.rows![0]![1], 'AED 120,580 — 4% of property value')

console.log('studio-recalc: all checks passed')
