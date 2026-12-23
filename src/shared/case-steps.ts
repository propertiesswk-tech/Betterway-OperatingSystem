/**
 * The twelve office steps of a mortgage case, folded into six that clients and partners understand.
 * Used by the partner portal, the client portal and the answers the server sends to both.
 */
export const CASE_STEPS = [
  { key: 'new', label: 'New referral', short: 'Received', from: 1, to: 2, next: 'A Betterway adviser contacts the client and checks eligibility.', client: 'We received your application. Your adviser calls you to confirm your details and what you can borrow.' },
  { key: 'preparing', label: 'Preparing application', short: 'Documents', from: 3, to: 4, next: 'We are choosing banks and collecting documents.', client: 'We compare banks for you and collect your documents. Please upload anything still marked as needed.' },
  { key: 'bank', label: 'With the bank', short: 'Bank approval', from: 5, to: 6, next: 'The application is with the bank for approval.', client: 'Your application is with the bank. We follow it every day and tell you when it is approved.' },
  { key: 'valuation', label: 'Valuation', short: 'Valuation', from: 7, to: 7, next: 'The bank is valuing the property.', client: 'The bank sends a valuer to confirm the price of the property.' },
  { key: 'offer', label: 'Final offer', short: 'Final offer', from: 8, to: 9, next: 'The final offer is signed; transfer is being arranged.', client: 'You sign the final offer letter and we arrange the developer NOC and the transfer.' },
  { key: 'disbursed', label: 'Disbursed', short: 'Loan paid out', from: 10, to: 12, next: 'The loan is paid out. Your payout follows.', client: 'The bank has paid out your loan. Congratulations on your home.' },
] as const

export type CaseStep = (typeof CASE_STEPS)[number]

export function caseStepFor(stageOrder: number): CaseStep {
  return CASE_STEPS.find(s => stageOrder >= s.from && stageOrder <= s.to) ?? CASE_STEPS[0]
}
