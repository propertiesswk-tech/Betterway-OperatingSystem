# Mortgage Workflow Review — Findings and Fixes

> Record of the review of December 2026. Later changes are in [HISTORY.md](HISTORY.md).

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

## 3. Eligibility checks, live alerts and items closed in the second pass

| # | What was wrong or missing | Now |
|---|---|---|
| 26 | The eligibility result was one sentence and a grey table | Green / red verdict banner; a pass / watch / fail checklist (inputs, age and tenure, bank minimum income, existing DBR, stress-tested DBR, LTV and down payment, income multiple, card limits, banks that can lend, income policy notes); numbered recommendations with exact figures (close EMIs, cut card limits up to what the client holds, extra income, extra down payment, target price, longer tenure re-run, include the other bank type, documents to collect, cash to arrange). Bank rows are green when the bank lends and red when it cannot, with the reason. The same content goes into the PDF / studio export |
| 27 | The 12 extra panel banks ignored the age limit, the bank minimum income and missing inputs | They follow the same rules as the rate-sheet banks, so the grid never shows a bank as eligible when every other check fails |
| 28 | Notifications reached the browser only by polling every 45 seconds; the server's live stream was never used | The bell listens to the live stream (one-time ticket, reconnects on its own, 20-second check as a fallback). New alerts open a pop-up in the centre of the screen with a sound, Open / Mark read / Later, a queue when several arrive, and a desktop alert when the tab is in the background. Staff can turn pop-ups off in the bell menu |
| 29 | Tasks given on the home board or the record screens notified nobody; only the mobile API did | Every path alerts the assignee (a task from an Owner is flagged "From the owner"), re-assignment alerts the new person, and the creator is told when someone else finishes it |
| 30 | Anyone signed in could change or close any task by its number | Only the assignee, the creator, Owners and team leads can |
| 31 | Owner notes to a person or to all staff, and owner approve / reject decisions, told nobody | The person (or all staff, for an owner broadcast) gets a live alert; the requester hears the decision and the note |
| 32 | The engine's leadership alert for edits made with a reason was never connected | Connected |
| 33 | Bank emails were only logged | When the `SMTP_*` variables are set on the server, the email is sent with the matching case documents attached and marked Sent / Send failed with the reason; without SMTP it is logged and "Open in Mail" stays. The demo workspace never sends |
| 34 | Calculators, partner tools and document tools used an older fee model (no agency fee, fixed fees) | They use Eligibility & Bank Offers fee builder and list every line with its basis |
| 35 | Trustee fee at handover could only be changed by typing 0 | "Charge trustee fee" switch on the desk, with a note for handovers |
| 36 | The case list read the newest 200 cases company-wide, then filtered by access | Access is applied while reading, so each person sees their own cases however old |
| 37 | A case could move stage with no sign of the evidence | Soft check: moving ahead still works, but the coordinator is told what is missing (no bank submitted, AIP, valuation, FOL, developer NOC, disbursal, pending mandatory documents); it is saved on the stage history and included in the case alert |
| 38 | The income explanation always said "50% bonus" and "80% rent", even when those were edited | Shows the percentages used |

## 4. Mobile app (Betterway OS)

| # | Found | Now |
|---|-------|-----|
| 39 | The app's live connection asked the server for a `/api/v1/live` route that does not exist, so it never connected; new alerts waited for the 60-second poll | The app reads the same live stream as Betterway Inside (`GET /api/inside/stream`) while it is open; new alerts, chat and call pings arrive at once. Push notifications still cover the background |
| 40 | No in-app alert: a new task or owner instruction only showed as a phone banner | Centre-screen pop-up for new tasks, owner instructions and approvals, styled by kind (owner in gold), with Open, Mark read and Later, plus a vibration. A "Pop-up alerts" switch on the Notifications screen turns it off |
| 41 | The quick quote used its own maths (flat 6.5% stress, its own fee list), so phone and desk numbers differed | The calculator uses the shared eligibility engine: green ELIGIBLE / red NOT ELIGIBLE verdict, the same checks and recommendations as the desk, each bank in green or red with its reason, and the proposal's fee lines for cash needed |
| 42 | The phone's notification list did not say whether an alert was an owner item or a task, and opening one did not mark it read | Alerts show FROM OWNER, TASK or APPROVAL; opening marks them read; task alerts open the Tasks tab |
| 43 | A note written in the app for a colleague, or an owner's note to the whole team, alerted nobody | It alerts them the same way as a note on the web home board |

The mobile app ships as a new store build (it has no over-the-air updates). The server changes (alert kind in the app's
list, note alerts, task links) take effect when the server is deployed; the live stream already exists on the server.

## 5. Still open (needs a decision or an outside setup)

1. **Bank replies arrive only through the webhook** (`POST /api/v1/case-logins/bank-mail-webhook` with
   `BW_BANK_MAIL_WEBHOOK_SECRET`) or by pasting into the analyser. A mailbox rule that forwards bank replies to the
   webhook is needed for automatic tracking.
2. **Sending needs an SMTP account.** Set the `SMTP_*` variables on the server (host, port, user, password and
   sender; there is no screen for them). Until then bank emails are logged only.
3. **Trustee fee at handover** is charged by default. Confirm with operations whether the trustee office fee applies on
   Oqood-to-title handovers for your banks; switch it off per deal with "Charge trustee fee".
4. **Stage evidence is a warning, not a block,** on the case file. The *All Mortgage Cases* does ask for a short evidence note
   before a case moves forward. Making the warning a hard stop is a policy decision.
5. **Case stage is the furthest any bank has reached.** If the chosen bank later declines, the case stage does not move back
   on its own (rollback stays an Owner action); the bank's own status shows "Declined".
6. Eligibility "cash needed" uses the benchmark bank's processing and valuation fee; the proposal uses the banks chosen
   in the proposal. Both are labelled; they differ only when different banks are compared.
