// Eligibility & Bank Offers engine shared by the OS page and the phone app, and the app's editable client document.
import assert from 'node:assert/strict'
import * as desk from '../src/shared/mortgage/desk'
import {
  documentHtml,
  documentMessage,
  editCell,
  editSection,
  openDocument,
  sectionLines,
  toggleLine,
} from '../mobile-native/src/lib/desk-document'

const RATES: desk.DeskRates = { eibor: { oneMonth: 4, threeMonth: 4.2, sixMonth: 4.4 } as desk.DeskEibor, banks: [] }
const advisor = { name: 'Test Advisor', email: 'advisor@example.com' }
const run = (d: desk.DeskState) => {
  const elig = desk.evaluateDesk(d, RATES.banks)
  return { elig, proposal: desk.calculateDeskProposal(d, elig.summary, RATES.eibor) }
}
const client: desk.DeskState = { ...desk.defaultDeskState(), clientName: 'Client <One>', propertyValue: '2000000', monthlyIncome: '45000' }

// 1. Every bank in the list can be chosen and gives a priced offer
const { elig, proposal } = run(client)
assert.equal(elig.summary.recommendedLoanAed, 1_600_000)
for (const b of desk.ALL_24_BANK_CHOICES) {
  const p = run({ ...client, slots: desk.selectBankForSlot(client, 0, b.code, RATES) }).proposal
  assert.ok(p.offers.find((o) => o.idx === 0)!.result.first.emi > 0, `${b.code} must price`)
}

// 2. Edited terms reach the comparison and the record that is saved
const edited: desk.DeskState = {
  ...client,
  slots: client.slots.map((s, i) =>
    i === 0 ? { ...s, fixedRatePct: '3.33', fixedYears: '5', processingFeeMode: 'custom_flat', processingFeeCustomAed: '1000', processingFeeVatMode: 'no_vat', cashbackAed: '2500' } : s,
  ) as desk.SlotTuple,
}
const e = run(edited).proposal
const first = e.offers[0]!
assert.equal(first.result.input.fixedRatePct, 3.33)
assert.equal(first.result.input.fixedMonths, 60)
assert.equal(first.result.processingFeeAed, 1000)
assert.equal(first.cashbackAed, 2500)
assert.notEqual(e.signature, proposal.signature, 'An edit must mark the saved proposal as out of date')
assert.equal(run(edited).proposal.signature, e.signature)

// 3. One to three banks; at least one always stays
assert.equal(run({ ...client, slots: desk.setActiveBankCount(client.slots, 1) }).proposal.offers.length, 1)
assert.equal(run({ ...client, slots: desk.setActiveBankCount(client.slots, 3) }).proposal.offers.length, 3)

// 4. The document: hidden and edited lines, live totals, escaping
let doc = openDocument(desk.buildProposalDocument(client, proposal, advisor))
const closing = doc.sections.find((s) => s.calc?.total)!
const totalAt = sectionLines(closing).findIndex((l) => l.label.toLowerCase() === closing.calc!.total!.toLowerCase())
assert.ok(totalAt > 0, 'The fee table has a total')
const before = sectionLines(closing)[totalAt]!.cells[0]
doc = toggleLine(doc, closing.id, 1)
const now = () => doc.sections.find((s) => s.id === closing.id)!
assert.notEqual(sectionLines(now())[totalAt]!.cells[0], before, 'Hiding a fee lowers the total')
doc = toggleLine(doc, closing.id, 1)
assert.equal(sectionLines(now())[totalAt]!.cells[0], before, 'Showing it again restores the total')
doc = editCell(doc, closing.id, 1, -1, 'Renamed fee')
assert.match(documentHtml(doc), /Renamed fee/)
assert.match(documentHtml(doc), /Client &lt;One&gt;/)
assert.doesNotMatch(documentHtml(doc), /<One>/)
doc = editSection(doc, closing.id, { hidden: true })
assert.doesNotMatch(documentHtml(doc), /Renamed fee/, 'A hidden section is left out')

// 5. Hidden bank names appear nowhere in what is sent
const blindState = { ...client, blindMode: true }
const blindRun = run(blindState)
const names = proposal.offers.map((o) => o.name)
for (const source of [
  desk.buildProposalDocument(blindState, blindRun.proposal, advisor),
  desk.buildEligibilityDocument(blindState, blindRun.elig, advisor),
]) {
  const blind = openDocument(source)
  const sent = documentHtml(blind) + documentMessage(blind)
  for (const n of [...names, ...blindRun.elig.rows.map((r) => r.name)]) assert.ok(!new RegExp(`(?<![A-Za-z0-9])${n}(?![A-Za-z0-9])`).test(sent), `${n} must be hidden in ${source.title}`)
}
assert.ok(documentMessage(openDocument(desk.buildProposalDocument(client, proposal, advisor))).includes(names[0]!))

assert.equal(desk.maskBankNames('EIB at EIBOR + 1.5%', { EIB: 'Bank A' }), 'Bank A at EIBOR + 1.5%')

console.log('PASS: mortgage desk engine, bank choice, edited terms and the app document verified.')
