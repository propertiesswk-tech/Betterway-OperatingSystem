# Sidebar Cleanup — December 2026

The sidebar now follows the mortgage pipeline step by step, then the company folders. Every desk appears once, defined in `src/shared/sidebar-catalog.ts` (checked by `tests/sidebar-pipeline.ts`).

This is a record of that cleanup. What changed later is marked in the tables. Section 6 shows the menu as it is now.

Items below were taken off the sidebar, the `/home` launcher, Ctrl+K and *New*. Their pages still open by address. Deleting their code is a separate decision. What each remaining desk does, and why it is needed, is in `SIDEBAR-GUIDE.md`.

## 1. Items that appeared twice

| Item | Where it was repeated | Kept at |
|---|---|---|
| Pinned folder (Cold Calling, Eligibility & Bank Offers, All Mortgage Cases (12 steps), Mortgage Applications, Betterway Inside) | Pinned and their own folders | Their own folders |
| Owner Home | My Day and Operations | My Day |
| Onboarding Kits | HR and Tools | HR & Team |
| Partner Agents (`/partner-agents`) | Same page as `/partners` | Company Operations › Partner Agents |

## 2. Items that are a tab or copy of another page

| Removed | Why | Use instead |
|---|---|---|
| Follow-Ups | Tab of Cold Calling | Cold Calling |
| Leads list (`/e/leads`) | Same records as the CRM ledger | Leads |
| Opportunities | CRM tab with a second stage list next to the 12-stage board | All Mortgage Cases |
| Lead Routing | CRM tab | Leads |
| WhatsApp desk | Opens `wa.me` with three fixed texts | WhatsApp button on the record |
| Email desk | Opens `mailto:` | Email button on the record |
| Pre-Approvals | Listed 3-bank proposals, not pre-approvals | Eligibility & Bank Offers (proposals), Mortgage Applications (AIPs) |
| Unified Search | Same search as Ctrl+K | Ctrl+K |
| Utility Tools | Same Excel export as Backups | Settings › Backups & Excel Export |

## 3. Not needed in the pipeline (stubs, demos, launcher-only)

| Removed | Why | Use instead |
|---|---|---|
| My Assigned Deals | Stub; showed every deal when none were assigned | All Mortgage Cases, Advisor Desk |
| Team Today (`/command`) | Four counters and EIBOR, all on Home | Home, My Team |
| Contacts (`/e/contacts`) | Not used by any pipeline stage | Leads |
| Demo Scenarios | Demo data | — |
| Translator | Not part of any procedure | AI Assistant. The page (`/translator`) works for people who open it by address or from the phone app |
| Sections & Menu locks | Saved settings nothing read | Change the Layout |
| Sales & Disbursal workbench, Mortgage Cases list | Same cases as the board | All Mortgage Cases |
| Approved Projects, Bank Products, UAE Market Pulse | Reference data shown inside Eligibility & Bank Offers | Eligibility & Bank Offers |
| Team Chat (`/chat`) | Same messenger as Betterway Inside | Betterway Inside |
| Client Vault reveal (`/crm-vault`) | CRM *Masked Contacts* tab | Leads |
| Master Log | Decisions has a Master Log filter | Decisions |
| Field Live Map | Company Overview shows GPS | Company Overview |
| My Work & Shifts | Covered by Advisor Desk and Attendance | **Back in *My Day* as My Work** (later in December 2026): open tasks and handover notes |
| Client Portal, Partner Portal | Public pages, not staff desks | — |
| My Profile | In the profile menu | Profile menu |
| Sidebar customiser (`/sidebar`) | Now opens Change the Layout | Change the Layout |

## 4. Renamed or moved

- **Form F → Agreements:** it always opened DSA and service agreements (`/e/contracts`).
- **Added to the sidebar** (were only in the launcher): Reports, Warnings & Notices, Owner Withdrawals (Owners), Staff Accounts.

## 5. Top bar and launcher buttons removed

- Workspace Navigator drop-down (repeated the sidebar).
- Second *Customise* (palette) button; the profile menu keeps *Customise Theme & RTL*.
- Stage ribbon under the top bar, and its *Show Mortgage Stage Stepper* switch; stage numbers are now on the pipeline desks.
- *Pin to Sidebar* on launcher tiles; pins were saved but never shown.
- Owner Decisions banner in the sidebar; the pending count is on the *Decisions* desk.
- *New* menu: CBUAE Eligibility Check, New Mortgage Application and Generate Document (each is a desk in the pipeline); *New Lead* and *New Mortgage Case* stay.

## 6. Sidebar order now

1. **My Day:** Owner Home (Owners) or Home, Advisor Desk, My Work, Daily Work & Plan, My Team, My Expenses
2. **Leads & Cases:** All Mortgage Cases (1–12), Case Groups · 01 Cold Calling, Bulk Sheets (Owners, Office Admin, HR), Leads, Enquiries, Assign Work, Team Leads · 02 Consultations · 02–03 Eligibility & Bank Offers · 03 Client Agreement & KFS · 04 Client Documents, Bank Statement Check, Bank Forms · 05–06 Mortgage Applications · 07 Valuations · 08 Final Offer (FOL) · 09 Developer NOC · 10 Manager’s Cheques, Property Transfer (DLD) · 11 Commissions · 12 Fixed Rate Ending · Cancelled Cases & Refunds
3. **Company Operations:** Decisions (Owners), Company Overview (Owners), Dashboard, Reports, Calendar, Betterway Inside, Team Meetings, Automations, Partner Agents, Website, Social Media, Agreements, Company Records, Delete Requests
4. **HR & Team:** Staff & Salaries, Leave & HR Documents, Positions, Attendance Sheet, Pay Salaries, Attendance QR, Bank & Client Visits, Warnings & Notices, Company & Staff Documents, New Staff Guide & Brand Files, Digital Business Cards, Mortgage Academy
5. **Accounts & Compliance:** Tax Invoices, Invoice Design, Receipts, Payments, Bills, Expenses & Petty Cash, Bank Statement Matching, Profit & Loss and VAT, Owner Withdrawals (Owners), Client Checks (KYC / AML)
6. **Tools:** Letters & Templates, Write a Letter, PDF & Scan Tools, All Files & E-Signatures, Mortgage Calculators, Amortization Sheet, AI Assistant, My Lists, Mobile Apps
7. **Settings:** Company Settings, Staff Accounts, Roles & Access, Integrations, Change the Layout, Backups & Excel Export, Change History

Each role sees only the desks its permissions open.
