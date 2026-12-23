# Betterway Mortgages OS — Locked Sovereign DIFC Baseline Record (`v4.1.0-sovereign-difc`)

> **Status:** Locked Corporate Brand, Lifecycle & CBUAE Formulas Reference (enforced by `tests/brand-governance.ts` and `tests/cbuae-mortgage-math.ts`)  
> **Code Anchors:** [`src/shared/corporate-footer.ts`](../src/shared/corporate-footer.ts) · [`src/web/lib/brand.ts`](../src/web/lib/brand.ts) · [`src/shared/mortgage/cbuae-math.ts`](../src/shared/mortgage/cbuae-math.ts)

---

## 1. Sovereign DIFC Corporate Identity

- **Official Canonical Logo (LOCKED):** Sculpted emerald-teal & brushed gold `b` emblem with glossy black house (gold roof, chimney & door) paired with bold `betterway` + spaced gold `M O R T G A G E S` (`public/brand/betterway-logo-horizontal-light-transparent.svg`, `public/brand/betterway-logo-horizontal-dark-transparent.svg`, `public/brand/betterway-icon.svg`, `public/brand/betterway-favicon.svg`). Legacy retired squircle logo subfolders are permanently prohibited.
- **80 / 15 / 5 Colour Architecture (`src/web/styles/tokens.css`):**
  - **80% Calm Editorial Surfaces:** Warm Alabaster Paper (`#F1EFE9`), Pure White (`#FFFFFF`), and 1px hairlines (`#DEDAD0`).
  - **15% Midnight Banking Navy Authority:** Deep Midnight Navy (`#070E1A`) and Elevated Card Navy (`#0C1524`).
  - **5% Sovereign Gold & Emerald:** Champagne Gold (`#D7B158`) and WCAG-AA Sovereign Emerald (`#0E6954` / `#179373`).
- **Typography:** `IBM Plex Sans` for text and `Switzer` for headings, with tabular numerals (`tabular-nums`) for all AED amounts, EMIs, LTVs, and DBRs; `IBM Plex Sans Arabic` for RTL Arabic; `IBM Plex Mono` for Mortgage Application reference IDs, EIBOR rates, and IBANs.
- **Official Corporate Credentials:**
  - Legal Name: `Betterway Mortgage Broker L.L.C` (Trading as `Betterway Mortgages`)
  - Dubai DET Licence: `1193921` (`DUL CC5804`) — Activity: `Mortgage Broker`
  - Office Address: `Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai` (as defined in `BW_COMPANY_ADDRESS`)
  - Phone and email: `+971 55 155 4680` · `info@betterwaymortgages.ae`
  - Office hours: Mon–Fri 9:30 AM – 6:30 PM, Sat 10:00 AM – 4:00 PM, Sunday closed
  - Fee Policy: `AED 0 Client Broker Fee`

---

## 2. Locked Mortgage Lifecycle Terms

1. **Leads:** Prospects captured from any acquisition channel (Website, Property Finder, Bayut, WhatsApp, Referral, Partner Agency, Walk-in, Phone Call).
2. **Enquiry:** Qualified borrower entering CBUAE eligibility modeling, DBR stress testing, CTO/audited profit underwriting, and 3-bank product comparison.
3. **Client (Mortgage Application):** Committed borrower advancing to bank submission with an official Mortgage Application Reference ID (`BW-LGN-YYYY-XXXXXX`), 12-stage application pipeline (`01` Enquiry → `12` Client Care), Main Applicant + optional Co-Borrower KYC & mirrored document checklist, and isolated Client Portal.

---

## 3. Up-to-Date 2026 UAE CBUAE Calculation Rules

- **Salaried (Resident):**
  - Assessed Monthly Income = `Fixed Monthly Salary + (Annual Guaranteed Bonus × 50% ÷ 12) + (Verified Annual Rental Income × 80% ÷ 12)`
- **Self-Employed — Method 1: 12M Company Credit Turnover (CTO):**
  - Assessed Monthly Income = `(12M Net Company Credit Turnover × Industry Margin % × Company Shareholding %) ÷ 12 + (Verified Annual Rent × 80% ÷ 12)`
  - Industry Margins: Trading 10%, Contracting 10%, Real Estate/F&B/Retail/Logistics 12%, Professional Consulting/Legal 15%, Tech/SaaS 18%, Medical/Healthcare 20%.
  - Apportioned Corporate Monthly Debt = `Company Monthly EMIs × Company Shareholding %`.
- **Self-Employed — Method 2: 2Y Audited Net Profit (Full Doc):**
  - Assessed Monthly Income = `(((Year 1 Net Profit + Year 2 Net Profit) ÷ 2 + Depreciation Add-Back) × Company Shareholding %) ÷ 12 + Verified Expensed Director Salary` (applies >20% YoY decline floor safeguard).
- **Self-Employed — Method 3: Low-Doc Personal / Company Bank Credits (6M / 12M):**
  - Assessed Monthly Income = `Avg Monthly Eligible Credits × Shareholding % × Recognition Factor %`, LTV capped at 60%–65% (50% second home).
- **Non-Resident (Salaried or Self-Employed Overseas):**
  - Applies Overseas Salaried / CTO / 2Y Audited formula minus Foreign Tax / FX Haircut % (default 15% on gross overseas income), capped at 60% LTV (50% off-plan).
- **Universal CBUAE Statutory Ceilings:**
  - **Max DBR:** `50%` of assessed monthly income (`Existing EMIs + 5% of all Credit Card & Overdraft Limits + Apportioned Corp EMIs + Stressed Mortgage EMI at Offered Rate + 2.00%`).
  - **Max Annual Income Multiple:** `7×` (Expat Residents & Non-Residents) / `8×` (UAE Nationals).
  - **Max LTV (Ready First Home):** Expat `80%` (≤ AED 5M) / `70%` (> AED 5M); UAE National `85%` (≤ AED 5M) / `75%` (> AED 5M); Second/Investment `60%` Expat / `65%` National; Off-Plan `50%`.
  - **Max Tenure:** `25 years`, capped by maturity age (`65` salaried expat/non-resident, `70` self-employed & UAE nationals).
  - **Cash-Only Closing Costs:** DLD 4% + AED 580, Trustee (AED 4,200 ≥ 500K / AED 2,100 < 500K incl. VAT), Mortgage Registration 0.25% + AED 290, Valuation, and Bank Arrangement must be settled in cash.

---

## 4. Access Isolation & Governance Locks

- **Mortgage Application Creator Isolation:** Each Mortgage Application created by an Advisor is open only to its creator, its assigned coordinator and the leadership / Co-Owner roles; website online applications assign cleanly to the advisory desk (`TEAM_MANAGER`).
- **Co-Owner Equality & Dual Quorum:** Both Co-Owner (`OWNER`) accounts have equal executive visibility, isolated `private_to_owner_id` Privacy Fast Track lanes, and mandatory **2-of-2 Co-Owner approval** before permanent Delete Bin purges or commission/partner payouts release.
- **Single-Application Client Portal (`/portal`):** Cryptographically isolated to the client's own `caseLoginId` and `refId`, protected by scrypt credentials and DB-backed lockouts.
- **Partner Portal (`/partner-portal`, `hub.betterwaymortgages.ae`):** Approved partners see only the client's first name, pipeline stage, loan amount and payout status. The lender's name appears only when an Owner or partner admin switches it on for that partner.
