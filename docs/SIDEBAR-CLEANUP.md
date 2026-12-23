# Sidebar Cleanup — December 2026

The sidebar now follows the mortgage pipeline step by step, then the company folders. Every desk appears once, defined in `src/shared/sidebar-catalog.ts` (checked by `tests/sidebar-pipeline.ts`).

This is a record of that cleanup. What changed later is marked in the tables. Section 6 shows the menu as it is now.

Items below were taken off the sidebar, the `/home` launcher, Ctrl+K and *New*. Their pages still open by address. Deleting their code is a separate decision. What each remaining desk does, and why it is needed, is in `SIDEBAR-GUIDE.md`.

## 1. Items that appeared twice

| Item | Where it was repeated | Kept at |
|---|---|---|
| Pinned folder (Cold Calling, Mortgage Desk, 12-Step Deals Board, Case Logins, Betterway Inside) | Pinned and their own folders | Their own folders |
| Owner Home | My Day and Operations | My Day |
| Onboarding Kits | HR and Tools | HR & Team |
| Partner Agents (`/partner-agents`) | Same page as `/partners` | Company Operations › Partner Agents |

## 2. Items that are a tab or copy of another page

| Removed | Why | Use instead |
|---|---|---|
| Follow-Ups | Tab of Cold Calling | Cold Calling |
| Leads list (`/e/leads`) | Same records as the CRM ledger | Leads & Enquiries |
| Opportunities | CRM tab with a second stage list next to the 12-stage board | Deals Board |
| Lead Routing | CRM tab | Leads & Enquiries |
| WhatsApp desk | Opens `wa.me` with three fixed texts | WhatsApp button on the record |
| Email desk | Opens `mailto:` | Email button on the record |
| Pre-Approvals | Listed 3-bank proposals, not pre-approvals | Mortgage Desk (proposals), Case Logins (AIPs) |
| Unified Search | Same search as Ctrl+K | Ctrl+K |
| Utility Tools | Same Excel export as Backups | Settings › Backups & Excel Export |

## 3. Not needed in the pipeline (stubs, demos, launcher-only)

| Removed | Why | Use instead |
|---|---|---|
| My Assigned Deals | Stub; showed every deal when none were assigned | Deals Board, Advisor Desk |
| Team Today (`/command`) | Four counters and EIBOR, all on Home | Home, My Team |
| Contacts (`/e/contacts`) | Not used by any pipeline stage | Leads & Enquiries |
| Demo Scenarios | Demo data | — |
| Translator | Not part of any procedure | In-House AI. The page (`/translator`) works for people who open it by address or from the phone app |
| Sections & Menu locks | Saved settings nothing read | Customise UI |
| Sales & Disbursal workbench, Mortgage Cases list | Same cases as the board | Deals Board |
| Approved Projects, Bank Products, UAE Market Pulse | Reference data shown inside Mortgage Desk | Mortgage Desk |
| Team Chat (`/chat`) | Same messenger as Betterway Inside | Betterway Inside |
| Client Vault reveal (`/crm-vault`) | CRM *Masked Contacts* tab | Leads & Enquiries |
| Master Log | Decisions has a Master Log filter | Decisions |
| Field Live Map | Owner Suite shows GPS | Owner Suite |
| My Work & Shifts | Covered by Advisor Desk and Attendance | **Back in *My Day* as My Work** (later in December 2026): open tasks and handover notes |
| Client Portal, Partner Portal | Public pages, not staff desks | — |
| My Profile | In the profile menu | Profile menu |
| Sidebar customiser (`/sidebar`) | Now opens Customise UI | Customise UI |

## 4. Renamed or moved

- **Form F → Agreements:** it always opened DSA and service agreements (`/e/contracts`).
- **Added to the sidebar** (were only in the launcher): Reports & MIS, Warnings & Notices, Owner Withdrawals (Owners), Staff Accounts.

## 5. Top bar and launcher buttons removed

- Workspace Navigator drop-down (repeated the sidebar).
- Second *Customise* (palette) button; the profile menu keeps *Customise Theme & RTL*.
- Stage ribbon under the top bar, and its *Show Mortgage Stage Stepper* switch; stage numbers are now on the pipeline desks.
- *Pin to Sidebar* on launcher tiles; pins were saved but never shown.
- Owner Decisions banner in the sidebar; the pending count is on the *Decisions* desk.
- *New* menu: CBUAE Eligibility Check, New Case Login and Generate Document (each is a desk in the pipeline); *New Lead* and *New Mortgage Case* stay.

## 6. Sidebar order now

1. **My Day:** Owner Home (Owners) or Home, Advisor Desk, My Work, My Team
2. **Mortgage Pipeline:** Deals Board (1–12) · 01 Cold Calling, Calling Lists, Leads & Enquiries · 02 Consultations · 02–03 Mortgage Desk · 03 Mandate & KFS · 04 Client Documents, CTO Statement Check, Bank Forms · 05–06 Case Logins · 07 Valuations · 08 Final Offer (FOL) · 09 Developer NOC · 10 Manager Cheques, DLD Transfer · 11 Commissions · 12 Rate-Reset Watch · Withdrawals & Refunds
3. **Company Operations:** Decisions (Owners), Owner Suite (Owners), Dashboard, Reports & MIS, Calendar, Betterway Inside, Team Meetings, Automations, Partner Agents, Website Studio, Social Media Hub, Agreements, Company Records, Delete Requests
4. **HR & Team:** Team & HR 360°, Leave & HR Documents, Positions & Teams, Attendance QR, Field Visits GPS, Warnings & Notices, Company & Staff Vault, Onboarding & Brand Kits, Digital Business Cards, Mortgage Academy
5. **Accounts & Compliance:** Tax Invoices, Invoice Studio, Receipts, Payments, Bills, Expenses & Petty Cash, Bank Matching, P&L & VAT 201, Owner Withdrawals (Owners), KYC / AML Compliance
6. **Tools:** Document Studio, Word Studio, PDF & OCR Tools, All Files & E-Signatures, Mortgage Calculators, In-House AI, Custom Lists, Mobile Apps
7. **Settings:** Company Settings, Staff Accounts, Roles & Access, Integrations, Customise UI, Backups & Excel Export, Change History

Each role sees only the desks its permissions open.
