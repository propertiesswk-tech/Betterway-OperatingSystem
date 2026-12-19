# Mortgage Workflow Review — Findings and Fixes

Scope: the Dubai mortgage flow in Betterway OS, from lead and eligibility, through the bank proposal,
case login, coordinator review, applications to one or more banks by email, bank replies (more
documents, decline, approval), to valuation, FOL and disbursal.

Checked by `tests/mortgage-workflow-consistency.ts` (added to `npm test`) and the browser suite.

## 1. Eligibility and proposal calculations

| # | What was wrong | Effect | Now |
|---|---|---|---|
| 1 | Handover proposals charged the 4% DLD fee and the 2% agency fee | Cash needed overstated by about 6% of the price; the DLD fee is paid at Oqood registration | DLD transfer and agency fees apply to resale only. Handover shows "client equity (incl. amounts already paid to developer)" |
| 2 | Buyouts had no line for the current bank's early settlement fee | Refinance cash understated | Settlement line: amount entered, or the CBUAE cap (1% of the loan, max AED 10,000, + VAT) |
| 3 | Eligibility "cash needed" used its own fee model: no agency fee, ignored transaction type and the edited fees | Eligibility and proposal showed different cash figures for the same deal | Both use one fee builder (`buildClosingCostLines`); the test checks they match to the dirham |
| 4 | The proposal always quoted the maximum-LTV loan | When DBR limits the loan, the proposal showed a loan the client cannot get | "Loan quoted to every bank": CBUAE eligible loan (default), max LTV, or a typed amount, kept exactly |
| 5 | Proposal tenure ignored the age cap | EMI understated for older borrowers | Tenure = the shorter of the requested and the age-capped tenure; shown on screen |
| 6 | Self-employed low-doc: eligibility used 80% LTV while the proposal capped at 60% | Proposal errors ("80% above 60%") | Bank profile and income method stay in step |
| 7 | A typed 0 was replaced by a demo value (income 40,000, property 2.5M, valuation 3,150, bonus credit 50%, stress +2%, life insurance, rates) | Waived fees and zero values could not be entered | Blank uses the default; a typed 0 stays 0 |
| 8 | The bank's minimum processing fee was forced to 0; fee type and VAT mode not editable | Processing fee understated on small loans | Minimum kept; % / flat / waived and VAT mode are editable per bank |
| 9 | Processing and valuation fees were added into one figure; the fee schedule showed Option A only | Fees could not be checked per bank | Separate rows, plus a full per-bank breakdown table (each line with its basis) in the desk, the preview studio and the Excel file |
| 10 | After "Run eligibility" or "Save proposal", the screen kept showing that saved result even after edits | Numbers on screen did not follow edits | Always the live result; a saved proposal is marked "edited since saved"; the server check warns if it disagrees |
| 11 | Hard-coded labels: "DLD 4% + AED 580", "Loan (x% LTV)" showing the cap, "AED 0 broker fee" even with an arrangement fee, lender terms text from the rate sheet after edits | Documents contradicted the numbers | Labels and terms are built from the entered numbers |
| 12 | Loan exactly at the LTV cap could fail by rounding | False "above LTV cap" errors | Compared in dirhams; the error states both amounts |
| 13 | Excel export ignored most desk inputs (fees, insurance, processing mode, custom bank names, blind mode) and returned HTTP 500 on bad input | Excel differed from the screen | Built by the same server code as the proposal; returns 400 with the reason |
| 14 | Unknown bank codes were silently dropped from a proposal | A bank column could vanish | Rejected with a message |

## 2. Case workflow, coordinator, banks and notifications

| # | What was wrong | Now |
|---|---|---|
| 15 | Bank reply reader: "pre-approval declined" was read as pre-approved; any mention of "disbursal" marked the case disbursed and jumped it to stage 10; "please provide X for pre-approval" was read as approved | Declines first; approvals, valuation, FOL and disbursal need positive wording that is not negated, conditional or future ("not yet issued", "once disbursed", "will be issued"); a rejected document is a resubmission request; documents are recorded only when the bank asks for them |
| 16 | Replies matched a bank only by exact name | Matched by alias (ENBD = Emirates NBD) or by the sender's email domain |
| 17 | Each mail overwrote the bank's status, so a later document request undid a pre-approval | Status only moves forward on its own (a decline always applies); every bank has its own timeline of emails, status changes and document events; statuses use one list |
| 18 | No coordinator on a case | The operations owner of the case is the coordinator: shown on the case, assignable by Owners, Operations, Team Manager or Office Admin; the assigned coordinator can always open the case |
| 19 | Stage changes, notes, document status and bank status changes notified nobody; bank replies did not reach the advisor; client portal messages went to the advisor and one fixed mailbox | Every event goes to the case team (advisor who logged it, coordinator, team manager), except the person who did it |
| 20 | Notification links pointed to `/case-logins/:id`, a page that does not exist | Links open `/coordinator?ref=…`; old links redirect |
| 21 | Bank document requests could never be closed | Uploads (staff or client portal) close the matching request; buttons for Received, Sent to bank, Waived; the next-step banner shows what to send |
| 22 | Stage SLA hours were defined but nothing checked them (no scheduled job) | Hourly sweep: stage over its SLA, and bank documents pending over 48 hours, once per case per day |
| 23 | New cases invented data: AED 2.5M property, 80% loan, "Dubai Hills Estate"; the coordinator form came prefilled with a demo phone and amounts | Unknown values stay empty / "To be confirmed"; property value and loan are required on the form |
| 24 | A failed sync to the 12-step pipeline was swallowed | Logged |
| 25 | Demo text prefilled on the desk (client name, valuer, bank emails, a sample bank reply) | Cleared |

## 3. Still open (needs a decision or an integration)

1. **Bank emails are logged, not sent.** There is no outgoing mail service in the system. The coordinator logs the email and
   opens it in their own mailbox ("Open in Mail", subject tagged with the case reference). To send from the system,
   connect a mail provider.
2. **Bank replies arrive only through the webhook** (`POST /api/v1/case-logins/bank-mail-webhook` with
   `BW_BANK_MAIL_WEBHOOK_SECRET`) or by pasting into the analyser. A mailbox rule that forwards bank replies to the
   webhook is needed for automatic tracking.
3. **Calculators page and partner tools** still use the older simplified fee model (`calculateDldClosingCosts`: no agency fee,
   fixed valuation and arrangement fee). Their cash figures can differ from the Mortgage Desk. Recommended: switch them to
   `buildClosingCostLines`.
4. **Trustee fee at handover** is still charged. Confirm with operations whether the trustee office fee applies on
   Oqood-to-title handovers for your banks.
5. **Case list limit:** `GET /api/v1/case-logins` reads the newest 200 cases, then filters by access, so a user whose cases
   are older than the newest 200 company-wide will not see them in the list.
6. **Stage evidence is not enforced:** a case can be moved to "Pre-Approval" without the AIP uploaded. The SLA reminder shows
   the evidence each stage needs; making it a hard check is a policy decision.
7. **Case stage is the furthest any bank has reached.** If the chosen bank later declines, the case stage does not move back
   on its own (rollback stays an Owner action); the bank's own status shows "Declined".
8. Eligibility "cash needed" uses the benchmark bank's processing and valuation fee; the proposal uses the banks chosen
   in the proposal. Both are labelled; they differ only when different banks are compared.
