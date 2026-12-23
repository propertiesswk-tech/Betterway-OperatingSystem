# Design Document: Betterway OS v5 — 100% SWKOS Engine Replica for Dubai Mortgages

> **Kept as history.** This is the plan of 15 December 2026, before the work was done. Versions, addresses, hosting and file names have changed since. For how things are now, start at the [README](../../../README.md).

**Date:** 2026-12-15  
**Source Architecture:** `swkpropertiesuae/SWKOS` (`main @ 34d7530`, 14 Dec 2026)  
**Target Repository:** `swkpropertiesuae/BETTERWAYOS` (currently `main @ aede715`, 14 Dec 2026)  
**Production Domain:** `https://os.betterwaymortgages.ae` (Inside host: `https://inside.betterwaymortgages.ae`, Public Website: `https://betterwaymortgages.ae`)

---

## 1. Intent & Why

Betterway Mortgage Broker L.L.C (`DET Licence 1193921`, `DUL CC5804`, Dubai, UAE) wants **Betterway OS** (`BETTERWAYOS`) to operate on the **exact same battle-tested architecture, UI/UX ergonomics, mobile apps, and AWS deployment model** as **SWK OS** (`SWKOS`), while being **100% tailored to Dubai & UAE mortgage brokerage operations**.

Today, `SWKOS` runs on a fast, unified Vite 7 + React 19 + Fastify 5 + metadata-driven SQLite/PostgreSQL engine with two full native Expo 58 Android apps (`SWK OS` + `SWK Inside` with an always-on Kotlin SSE service), Playwright+dual-DB CI, and a simple AWS Lightsail Docker + Cloudflare Tunnel stack. `BETTERWAYOS`, by contrast, runs on Next.js 15 + Supabase JS + Amplify with a WebView Inside wrapper and lacks SWK's 150-entity customizable engine, Work/Automations, Advisor Desk, My Lists, Leadership Field Live Map, server-side Chromium PDFs, and native Inside Android app — even though it already holds world-class, locked Dubai mortgage business logic.

Unifying `BETTERWAYOS` onto the `SWKOS` engine eliminates architectural drift permanently, gives Betterway staff the exact speed, UI, and dual native Android experience of `SWKOS`, preserves 100% of Betterway's CBUAE mortgage logic and live `betterwaymortgages.ae` integrations, and ships production-ready AWS Lightsail/EC2 and AWS ECS Fargate (UAE `me-central-1`) deployment stacks.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **100% SWKOS Core Engine Parity:** Vite 7 + React 19 + React Router 7 + TanStack Query + Fastify 5 + Dual SQLite/PostgreSQL (`pgbridge.ts` with `PG_SCHEMA=betterway` & `betterway_demo`) + Metadata-driven Entity DSL + Playwright Chromium PDF rendering + AES-256-GCM credential/vault encryption + Zod plain-language field-level error UX.
2. **100% Dubai Mortgage Domain Fidelity:** Every screen, entity, table, workflow step, dashboard metric, template, calculator, Academy course, and mobile screen speaks native Dubai mortgage brokerage (CBUAE rules, 24 UAE banks, 12-bank proposal matrix, live EIBOR, 12-step mortgage pipeline `01_ENQUIRY` → `12_CLIENT_CARE`, dual-applicant Co-Borrower Mortgage Applications, FOL, Developer NOC, DLD Mortgage Registration, Manager’s Cheques, Fixed Rate Ending, Bank DSA 50/50 + Partner Splits). Zero stray real-estate brokerage leakage (no Form A, Ejari leasing, PDC rent, Trakheesi, or SWK staff/company strings).
3. **100% SWKOS UI/UX Structure Dressed in Betterway's Locked DIFC Brand:** Identical shell, 58px top bar, Workspace Navigator Popup with live Green Ongoing / Red Lost badges, Workflow Stepper, Owner Home (`/owner`), Decisions (`/decisions`), Launcher (`/home`), Advisor Desk (`/advisor-desk`), Work/Automations, Owner Customiser (`/admin/sections`, `/lists`, Custom Fields), and 21st.dev interactive primitives — styled in Betterway's locked Sovereign DIFC palette (Alabaster `#F1EFE9`, Pure White `#FFFFFF`, Midnight Navy `#070E1A`, Sovereign Emerald `#0E6954`, Champagne Gold `#D7B158`) and official emerald-gold `b` house logo.
4. **Zero-Breakage External Contracts:** Keep 100% wire-compatible API endpoints, HMAC verification, headers, and cookies for `betterwaymortgages.ae` (website leads, online applications, client portal, partner portal), Hikvision office biometric door relay, weekday EIBOR cron, and daily 17-sheet Excel backup.
5. **Dual Native Android Apps + iOS Safari PWA:**
   - `mobile-native/` (`com.betterwaymortgages.os`, Expo 58, v4.2.0, `versionCode 50+` to upgrade cleanly over existing build 48) matching `SWKOS/mobile-native` v4.1.0 polish.
   - `mobile-inside/` (`com.betterwaymortgages.inside`, Expo 58, v1.2.1, `versionCode 5+`) replacing the Java WebView `inside-android/` with the full native React Native + Kotlin `BwLiveService.kt` always-on SSE/lock-screen-ringing/live-ack engine.
   - iOS Safari Add-to-Home-Screen PWA (`/manifest.webmanifest`, `/inside-manifest.webmanifest`, `sw.js`, `/get-app`, `/get-inside`, `/privacy`).
6. **Dual Production AWS Deployment Stacks:**
   - **Stack A (`deploy/lightsail/`):** AWS Lightsail (or UAE `me-central-1` EC2) Docker Compose (`betterwayos` + `cloudflared` Zero Trust Tunnel + `backup`) + Supabase Postgres + Cloudflare R2 backups (exact `SWKOS` model).
   - **Stack B (`infra/aws/`):** Corporate Enterprise AWS ECS Fargate in UAE `me-central-1` (`betterway-os-ecs.yaml`) + ALB restricted to Cloudflare IPs + `X-Betterway-Edge-Secret` + Secrets Manager + GitHub OIDC -> ECR -> ECS rolling deploy workflow.

### Non-Goals
- Rebuilding the separate public website repository (`swkpropertiesuae/BETTERWAYMORTGAGES` / `betterwaymortgages.ae`) — we only guarantee 100% backwards compatibility with its existing API relay contract.
- Building a native iOS App Store `.ipa` binary (per both `SWKOS` and `BETTERWAYOS` policy, iPhone/iPad uses Safari Add-to-Home-Screen PWA).
- Provisioning live AWS resources or pushing credentials/secrets to GitHub without explicit operator keys (we deliver verified IaC, Dockerfiles, runbooks, and CI workflows ready to deploy).

### Anti-Goals (What Would Make This a Failure)
- Any regression in 2026 CBUAE formulas (Salaried, Self-Employed 12M CTO / 2Y Audited Net Profit / Low-Doc, Non-Resident 15% haircut, 50% DBR, 7×/8× caps, LTV ceilings, Emirate closing fees).
- Breaking `betterwaymortgages.ae` intake, Client Portal (`/portal`), or Partner Agent Portal (`/partners/*`).
- Leaving any "SWK", "Al Saqr", "RERA ORN 51517", "Ejari", "Form A", or SWK staff names in UI, templates, PDFs, mobile apps, or docs.
- Replacing Betterway's locked official emerald-gold `b` house logo with the retired squircle logo or SWK icons.
- Losing live production data from legacy Supabase `public.*` tables during cutover.

---

## 3. Approaches Considered & Selected Approach

1. **Approach 1 — True 100% SWKOS Engine Clone + Full Dubai Mortgage Port (SELECTED):**
   - Preserve legacy Next.js v3 on branch `legacy/nextjs-v3`, and build the new `BETTERWAYOS` v5 directly on the `SWKOS` Vite 7 + React 19 + Fastify 5 + 150-entity SQLite/PostgreSQL + Dual Expo 58 Android stack, porting all Betterway mortgage engines, assets, brand tokens, portals, and `betterwaymortgages.ae` compatibility routes.
   - *Why selected:* Guarantees true 100% engine, UI, mobile, and deployment parity with `SWKOS` so both companies share one unified platform going forward.
2. **Approach 2 — Incremental Upgrade on Next.js 15 + Supabase (Rejected):**
   - Would avoid engine migration, but leaves `BETTERWAYOS` permanently divergent from `SWKOS` without the 150-entity customizable engine, server-side Chromium PDFs, dual-DB SQLite/Postgres parity, or shared maintenance velocity.

---

## 4. Locked Constraints & Domain Baseline

### 4.1 Corporate Identity & Dual-Owner Governance
- **Legal Name:** `Betterway Mortgage Broker L.L.C` (Trading as `Betterway Mortgages`)
- **Regulatory:** Dubai DET Licence `1193921`, DUL `CC5804`, Activity: `Mortgage Broker`, Policy: `AED 0 Client Broker Fee`
- **HQ Address:** `Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai, UAE`
- **Hours:** `Mon–Sat 09:25–18:30 GST` (Sunday closed; on-time grace configurable via `office_branches`)
- **Contact & Domains:** Phone `+971 55 155 4680`, Founder `+971 58 585 7900`, Email `info@`/`contact@`/`support@betterwaymortgages.com`, Website `https://betterwaymortgages.ae`, OS `https://os.betterwaymortgages.ae`, Inside `https://inside.betterwaymortgages.ae`
- **Official 9-Staff Roster & 7 Roles (`src/shared/bw-staff-access.ts`):**
  - **Tier 1 — Dual Owners (`OWNER`, full control, final approvers for Recycle Bin, Withdrawals, Master Log changes, Document Seals, Owner Home & Private Vault):**
    1. **Warda Kapadia** (`warda@betterwaymortgages.com`, `BW-001`, Founder & MD — personal executive view titled *Warda's Place*)
    2. **Shabib Siraj** (`shabib@betterwaymortgages.com`, `BW-002`, Executive Director — personal executive view titled *Shabib's Corner*)
  - **Tier 2 — Administration (`OFFICE_ADMIN`, under Owner oversight, manages office Wi-Fi lock & admin ops):**
    3. **Office Admin** (`admin@betterwaymortgages.com`, `BW-000`)
  - **Tier 3 — Management:**
    4. **Daniel Xavier** (`daniel@betterwaymortgages.com`, `BW-003`, `TEAM_MANAGER` — advisory desk lead, online website application assignee, reception QR)
    5. **Elton Frank** (`elton@betterwaymortgages.com`, `BW-004`, `OPERATIONS_MANAGER` — operations, coordination, reception QR, field visits)
    6. **Rahaba Azeez** (`rahaba@betterwaymortgages.com`, `BW-005`, `HR_MANAGER` — HR, attendance, leave, visas, WPS payroll)
    7. **Muhammad Nusrik** (`nusrik@betterwaymortgages.com`, `BW-006`, `IT_MARKETING` — website studio, campaigns, IT)
  - **Tier 4 — Mortgage Advisors (`ADVISOR`):**
    8. **Asif Khan** (`asif@betterwaymortgages.com`, `BW-007`)
    9. **Reshma Rajan** (`reshma@betterwaymortgages.com`, `BW-008`)
  - **Docs Hygiene Rule (preserved from Betterway CI):** Documentation files (`README.md`, `docs/**`) name roles only, never personal staff names or handles; verified by automated test.

### 4.2 Locked Visual Brand Identity (Sovereign DIFC over SWKOS Layout)
- **Logo Assets (copied verbatim from `BETTERWAYOS/public/brand/`):** Official sculpted emerald-teal & brushed gold `b` with glossy black house (`betterway-logo-horizontal-light-transparent.svg`, `betterway-logo-horizontal-dark-transparent.svg`, `betterway-icon.svg`, `betterway-favicon.svg`, high-res PNGs + maskable icons). Also generate Betterway letterhead header/footer/watermark assets for Chromium PDF & DOCX exports.
- **Colour Tokens (`src/web/styles/tokens.css`):**
  - **Light Mode (default, 80/15/5):**
    - Canvas `--bw-bg: #F1EFE9` (Alabaster Paper), Card `--bw-card: #FFFFFF`, Soft Well `--bw-soft: #F7F8FA`, Hover `--bw-hover: #EFF2F5`, Hairlines `--bw-line: #DEDAD0` / `#C9C4B8`, Ink `--bw-ink: #0B1320`, Muted `--bw-muted: #516075`.
    - Midnight Banking Navy executive panels `--bw-panel: #070E1A`, `--bw-panel-raised: #0C1524`, `--bw-panel-deep: #021125`.
    - Sovereign Emerald primary `--bw-primary: #0E6954`, hover `#0A4A3E`, mid `#179373`, tint `#EDF7F4`.
    - Sovereign Champagne Gold accents `--bw-gold: #D7B158`, accessible ink `#8A6518`, tint `#FAF5E8`.
    - Operational statuses: Green Ongoing `#059669`, Red Cancelled/Lost `#B92B27`, Amber Follow-Up `#A36207`.
  - **Dark Mode (`[data-theme="dark"]`):** Canvas `#070E1A`, Card `#0C1524`, Elevated `#132036`, Hairline `#1D2D45`, Primary `#179373`, Gold `#D7B158`, Ink `#F4F3EF`.
- **Typography:** Self-hosted `Switzer` (display), `IBM Plex Sans` / `Plus Jakarta Sans` (UI), `IBM Plex Sans Arabic` (Arabic/RTL), `IBM Plex Mono` (`tabular-nums` for AED, EMI, LTV, DBR, EIBOR, IBAN, Ref IDs).
- **Layout & Component System:** Identical to `SWKOS` (`Shell.tsx`, `Launcher.tsx`, `OwnerHome.tsx`, `EntityList.tsx`, `EntityForm.tsx`, `CorporatePrimitives21.tsx`, `NoticePanel.tsx`, `CustomiseUiDrawer.tsx`, `PageSectionEditor.tsx`, `MobileTabBar.tsx`) — zero bloated conflicting CSS overrides.

### 4.3 Locked Dubai Mortgage Engines (Ported 100% Verbatim + Unit Tested)
All pure TypeScript domain engines from `BETTERWAYOS/src/lib/domain/` and `src/lib/rates/` and `src/lib/compliance/` move into `src/shared/mortgage/` (shared identically by Web, Fastify Server, and byte-synced into `mobile-native/src/lib/shared/`):
1. `cbuae-math.ts`: Salaried, Self-Employed (12M CTO + 9 UAE industry margins, 2Y Audited Net Profit with >20% decline guard, Low-Doc bank credits), Non-Resident (15% FX/tax haircut), 50% DBR, 7×/8× income multiple, LTV ceilings (80/85/70/75/60/65/50%), maturity age caps (65/70), DLD/ADM/SRERD/RAK upfront cash rules.
2. `eligibility.ts`: Multi-bank CBUAE eligibility matrix with custom stress/DBR/card-limit/LTV/fee overrides, exact card-limit reduction & extra income remediation math, and calculation audit trail.
3. `credit-desk.ts`: 7-point credit analyst statement checklist & credit-card DBR reducer.
4. `uae-calculators.ts`: All 12 UAE institutional mortgage calculators.
5. `banks.ts` + `proposal-rates.ts` + `proposal-sheet.ts`: 24 UAE partner banks (with 24 logos in `public/banks/`), 12-bank detailed rate matrix (`STL`/`NSTL`/`SE_FULL`/`SE_LOW`/`NR`), 3-bank side-by-side proposal generator (blind-bank toggle, custom fees + VAT, month-by-month fixed→revert amortization, branded PDF + `.xlsx` workbook export).
6. `live-eibor-engine.ts` + `bank-rate-sheet-sync.ts` + `live-rates.ts`: Official CBUAE EIBOR scraper + fallbacks, Google Sheet/CSV bank rate sync, Owner-approved `PendingRateDraft`, live FX sync, website CMS revalidation webhook.
7. `workflow.ts`: 12-step mortgage lifecycle (`01_ENQUIRY` → `12_CLIENT_CARE`) with EN/AR labels, SLAs, ordered stage moves (Owner override), and dual-applicant Co-Borrower 18-item document checklist.
8. `statutory.ts`: Corporate-only bank account guard, 23-char UAE IBAN MOD-97 validator, FTA PINT AE UBL 2.1 XML, UAE FIU goAML XML, MOHRE WPS `.SIF`, UAE Labour Law EOSB gratuity.
9. `document-studio-templates.ts` + `kyc-templates.ts`: All 40 mortgage/company/HR/compliance templates on editable Betterway letterhead (plus View/Hide/Edit before Chromium PDF/DOCX/Email).
10. `communities.ts` (60 UAE freehold communities + WebP photos), `DEVELOPER_APL_PROJECTS` (APL developer projects + photos), `demo-scenarios-catalog.ts` (16 Niche Demo Scenarios), and `mortgage-academy-library.json` (6 HD videos, 11 decks/books, 12 objection sims, 5 CBUAE deal labs, 68 jargons).

---

## 5. System Architecture & 1:1 Mortgage Mapping

### 5.1 Tech Stack & Directory Layout
```text
BETTERWAYOS/
├── src/
│   ├── shared/
│   │   ├── entities/          # ~140 Mortgage-native DSL entities (zero real-estate leakage)
│   │   ├── mortgage/          # Ported CBUAE math, eligibility, 24 banks, proposals, calculators, workflow, statutory
│   │   ├── bw-staff-access.ts # Dual Owners + 7 roles + 9-staff roster + route guards
│   │   ├── corporate-footer.ts# Betterway letterhead & Chromium PDF repeated header/footer
│   │   ├── academy/           # Mortgage Academy courses, quizzes, encyclopedia, library manifest
│   │   └── ui-customization.ts
│   ├── server/
│   │   ├── index.ts, app.ts, config.ts, db.ts, pgbridge.ts, schema.ts, engine.ts, auth.ts, seed.ts, scheduler.ts
│   │   ├── domain/            # Mortgage pipeline, case logins, vault encryption, proposals, commissions, EIBOR, backups
│   │   ├── integrations/      # Zadarma Cloud PBX v9, LiveKit SFU, WhatsApp Cloud, Resend/SMTP, FCM/VAPID push, R2/S3, Website relay
│   │   ├── routes/            # Fastify routes: /api/* (SWKOS engine) + /api/v1/* (Website, Portals, Mobile, Hikvision, Cron)
│   │   └── lib/               # friendly-errors.ts, livekit.ts, net-guard.ts, pdf-chromium.ts, pii-shield.ts
│   └── web/
│       ├── App.tsx, main.tsx, index.css
│       ├── styles/            # 11 modular CSS sheets (tokens.css in Locked Sovereign DIFC palette)
│       ├── components/        # Shell.tsx, CorporatePrimitives21.tsx, HomeBoard.tsx, EntityList/Form, etc.
│       ├── lib/               # brand.ts, api.ts, meta.ts, mobileBridge.ts, pbxLive.ts, uiCustomization.ts
│       ├── bw/nav.ts          # 6 Mortgage Launcher Categories + dynamic Owner sections/custom lists
│       └── pages/             # All OS pages + /inside standalone + /portal + /kiosk + /card/:slug + /get-app + /get-inside
├── mobile-native/             # Expo 58 Android Betterway OS app (com.betterwaymortgages.os, v4.2.0, build 50+)
├── mobile-inside/             # Expo 58 Android Betterway Inside app (com.betterwaymortgages.inside, v1.2.1, build 5+, Kotlin BwLiveService)
├── public/                    # brand/, banks/, staff/, images/, projects/, academy/, fonts/, privacy.html, manifests, sw.js
├── deploy/
│   ├── lightsail/             # AWS Lightsail / UAE EC2 Docker Compose (betterwayos + cloudflared + backup)
│   └── livekit/               # Self-hosted LiveKit SFU setup
├── infra/aws/                 # Corporate AWS ECS Fargate UAE me-central-1 CloudFormation + Nginx/CF configs
├── tools/
│   ├── hikvision-relay/       # Office biometric door relay (preserved)
│   └── data/                  # migrate-legacy-supabase.ts (one-time copy from public.* -> betterway.*), backup scripts
├── tests/                     # CBUAE math, security, website/portal contracts, API suites (SQLite + PG), Playwright UI
├── Dockerfile                 # Node 22 bookworm-slim + Chromium + fonts + non-root user + /api/health
└── .github/workflows/         # ci.yml, mobile-android.yml, inside-native-build.yml, deploy-ecs.yml, scheduled-jobs.yml, daily-backup.yml
```

### 5.2 Database Schema Strategy (`src/server/schema.ts` + `src/shared/entities/`)
- **Dual-Mode Engine (exact `SWKOS` design):**
  - Local dev & CI SQLite: `DATA_DIR/betterway.db` (`better-sqlite3`, WAL mode).
  - Production & CI PostgreSQL: Supabase PostgreSQL via `pgbridge.ts` in dedicated schema `PG_SCHEMA=betterway` (never touching Supabase `public` tables, so zero exposure via PostgREST and safe side-by-side coexistence during legacy migration).
  - Optional isolated demo sandbox schema `betterway_demo` (strictly disabled in production, matching Betterway's security lock).
- **Mortgage-Native Entity Replacement (Replacing SWK Real-Estate Entities 1:1):**
  - *Keep unchanged from SWKOS:* Platform (`branches`, `departments`, `roles`, `users`, `announcements`, `webhooks`, `api_keys`, `email_outbox`, `automation_rules`, `custom_fields`, `attachments`), Masters (`countries`, `currencies`, `exchange_rates`, `vat_codes`, `charge_codes`, `payment_terms`, `communities`, `developers`), CRM (`parties`, `contacts`, `campaigns`, `leads`, `cold_calls`, `opportunities`, `activities`, `quotations`, `contracts`), Finance (`accounts`, `journal_entries`, `journal_lines`, `invoices`, `invoice_lines`, `bills`, `bill_lines`, `receipts`, `payments`, `bank_accounts`, `bank_transactions`, `expenses`, `agent_commissions`, `commission_payments`, `custom_invoices`), People/HR (`employees`, `attendance`, `leave_requests`, `immigration_cases`, `payslips`, `employee_warnings`, `field_sessions`, `daily_reports`), Work (`tasks`, `projects`, `workflow_runs`), Studio (`doc_templates`, `generated_docs`), Compliance (`kyc_checks`, `aml_reports`, `compliance_cases`, `agent_authorisations`), Enterprise & Approvals (`universal_approvals`, `recycle_bin_requests`, `deal_withdrawals`, `master_change_requests`, `esign_requests`).
  - *Replace Real-Estate Brokerage Entities (`properties`, `units`, `mandates`, `viewings`, `offers`, `sales_contracts`, `leases`, `rent_schedules`, `pdc_cheques`, `portal_listings`, `handovers`, `snagging_items`, `escrow_accounts`, `offplan_assignments`) with Dubai Mortgage Entities:*
    - `banks` (24 UAE partner banks + DSA rates) & `bank_products` (12-bank proposal rate matrix & EIBOR snapshots `eibor_snapshots`, `rate_drafts`)
    - `apl_projects` (Bank-approved developer projects & handover payment plans)
    - `mortgage_cases` (12-step pipeline `01_ENQUIRY` → `12_CLIENT_CARE`, permanent Ref # `BW-LGN-2026-XXXXXX`)
    - `case_logins` (Main Applicant + optional Co-Borrower with work emails, creator+Owner isolation, isolated single-case Client Portal credentials) + `case_login_documents` + `case_login_notes`
    - `bank_submissions` (multi-bank login tracking, RM contact, AIP/Pre-Approval offer, conditions, expiry)
    - `mortgage_proposals` (saved 3-bank comparison sheets & custom fee configurations)
    - `client_mandates` (Client Mandate & Key Facts Statement — KFS)
    - `bank_consultations` (Scheduled client/bank RM consultations & valuation appointments)
    - `case_valuations` (Valuation company, fee, report value, LTV impact, expiry)
    - `fol_records` (Final Offer Letters issued, signed, conditions)
    - `developer_nocs` (Developer SOA & NOC clearance)
    - `dld_mortgage_filings` (DLD Trustee transfer, Mortgage Registration `0.25% + AED 290`, Oqood/Title Deed)
    - `manager_cheques` (Transfer-day manager cheques ledger)
    - `rate_reset_schedules` (Fixed-rate expiry & refinance/buyout watch list)
    - `partner_agencies`, `partner_referrals`, `partner_payouts` (Real estate referral partner portal & payouts)
    - `advisor_desk_entries` (Replaces `sales_desk_entries` with kinds: `case`, `bank_login`, `valuation`, `noc`, `contact`)
    - `website_offers`, `website_banners`, `social_campaigns`, `case_study_scenarios`, `digital_cards`
    - `closing_forensic_dossiers`, `closing_cheque_ledger`, `forensic_field_reports`, `owner_commission_expenses`, `privacy_fast_track_jobs` (dual-owner private lanes for Warda & Shabib).

### 5.3 Preserved Wire-Compatible External & Portal API Contracts
The Fastify server registers an explicit compatibility router (`src/server/routes/website-compat.ts` + `client-portal.ts` + `partner-portal.ts` + `hikvision.ts` + `rates.ts`) preserving **100% exact URL paths, HTTP methods, headers, HMAC signatures, and cookies**:
- `GET /api/health` (returns `{ status: 'operational', ... }` for ALB, Docker, Cloudflare, and uptime checks)
- `POST /api/v1/intake/leads` & `POST /api/v1/intake/applications` (verified via `x-betterway-signature: sha256=...` using `BW_INTAKE_HMAC_SECRET` + signed `x-betterway-client-ip` / `x-betterway-relay-ts` / `x-betterway-relay-sig`, rate-limited 5 / 15m per IP)
- `POST /api/v1/portal/auth`, `GET /api/v1/portal/me`, `POST /api/v1/portal/notes`, `POST /api/v1/portal/documents/file` (isolated `bw_client_portal_session` cookie, 10 MB magic-byte validated uploads, `sanitizeCaseLoginForClient`)
- `POST /api/v1/partner-portal/register`, `POST /api/v1/partner-portal/auth`, `GET /api/v1/partner-portal/me`, `POST /api/v1/partner-portal/referrals` (12h `bw_partner_session` cookie, masked first-name + stage + payout only)
- `POST /api/v1/case-logins/bank-mail-webhook` (`BW_BANK_MAIL_WEBHOOK_SECRET`)
- `POST /api/v1/attendance/hikvision` (`BW_HIKVISION_HMAC_SECRET`)
- `GET /api/v1/rates/live`, `GET /api/v1/rates/cron-sync` (`Bearer $CRON_SECRET`), `GET /api/v1/public/rates`, `GET /api/v1/public/cms`, `GET /api/v1/public/vcard/:slug`
- Optional Cloudflare Origin Lock hook in `app.ts`: when `BW_CLOUDFLARE_EDGE_SECRET` is set (ECS Fargate mode), non-health requests without matching `X-Betterway-Edge-Secret` return `403 ORIGIN_LOCKED`.

### 5.4 Navigation & Frontend Screens (`src/web/bw/nav.ts` & `src/web/App.tsx`)
Mirrors `SWKOS` 1:1 across **6 Launcher Categories**:
1. **Mortgage Workflow (Start Here Daily):** `Advisor Desk` (`/advisor-desk` + `/academy`), `Cold Calling` (`/cold-calling` + Follow-ups), `CRM & Permanent Ref #` (`/crm`, `/e/leads`, `/e/contacts`, Client Vault `/crm-vault`, My Assigned Cases `/my-deals`, WhatsApp, Email, Follow-ups, Lead Routing), `All Mortgage Cases` (`/pipeline` 12-step mortgage board + Day Log), `Mortgage & Bank Desk` (`/mortgage-desk` 3-Bank Proposals, CBUAE Eligibility, Statements/DBR, Valuations, Mortgage Applications `/coordinator`, Live EIBOR/Bank Rates), `Closing & Disbursal` (`/e/mortgage_cases`, Client Agreement & KFS, Bank Consultations, Pre-Approval Offers, Form F, Developer NOC, Property Transfer (DLD), FOLs, Fixed Rate Ending, Manager’s Cheques, Referral Partners, Cancelled Cases & Refunds).
2. **Executive Dashboard, Company Overview & Internal Comms:** `Internal Dashboard` (`/dashboard`, Market & EIBOR Pulse `/market`, Reports), `Owner` (`/owner` Home with Decisions-first + UAE E-Invoicing alert, `/decisions`, `/owner-suite` [Warda's Place / Shabib's Corner] Private Deals, Closing Files, Bulk CSV/AI Upload, Combined Accounts/VAT), `Team Today` (`/command-center`, Operations Records, Manager Approvals, Delete Requests `/recycle-bin`, Calendar), `Betterway Inside` (`/get-inside` + `/inside` standalone web app), `Betterway Work` (`/my-work`, `/e/tasks`, `/e/projects`, `/automations`, `/e/workflow_runs`).
3. **Expenses, Accounts, Documents & Compliance:** `Expenses & Petty Cash` (`/expenses`), `ERP · Accounts` (Tax Invoices + Credit Notes + PINT AE, Custom Invoice Designer `/invoice-designer`, Receipts, 50/50 Commissions `/commissions`, Supplier Bills, Payments, Bank Statement Matching, IFRS Profit & Loss and VAT), `ERP · Documents` (Client Document Vault `/client-vault`, All Files `/documents`, E-Signatures `/e/esign_requests`), `ERP · Company Records` (`/master-log`: 24 Partner Banks, APL Projects, 60 Communities, Developers, Branches, Departments, Payment Plans), `ERP · Compliance` (KYC Checks, CBUAE & RERA Centre `/compliance`, AML & goAML, Trade Licences, Advisor & Partner Cards, Risk Cases).
4. **Team & Field Operations:** `HRM · Team & Payroll` (Team Directory `/team`, Staff HR Master `/e/employees`, Digital Business Cards `/digital-cards`, Reception QR `/reception-qr` + `/kiosk`, Attendance Log, Leave Requests, Visas/EIDs, Payroll WPS `/hr/wps`, Warning Register `/warnings`, Top Advisors Leaderboard `/advisors`), `HRM · Field Visits` (Start Field Visit GPS + SOS `/field-duty`, **Leadership Live Field Map `/field-live`**, Field Visits Log, Daily Reports).
5. **Website, Partners & Social:** `Website` (`/website` — offers, rates, team sync for `betterwaymortgages.ae`), `Partner Agents` (`/partners` — approve agencies & record payouts).
6. **Utility Tools, AI & Settings:** `Utility Tools` (`/utilities`, Write a Letter, Letters & Templates `/studio` [40 mortgage templates], PDF/OCR Tools, Mortgage Translator, 12 Mortgage Calculators `/calculators`, 16 Niche Demo Scenarios `/demo-scenarios`, Unified Search, Mobile Apps `/mobile-apps`, Customise Look & Sections `/customise-ui`, My Lists `/lists`), `AI Assistant` (`/ai` with PDPL PII Shield + `/ai-training`), `Settings` (`/admin/settings`, Branches, Roles & 40-Permission Matrix `/admin/roles`, Connections `/admin/integrations`, Backups & 17-Sheet Master Excel `/admin/backup`, Change History `/admin/audit`, Sections & Menu `/admin/sections`).

---

## 6. Dual Native Android Apps & iOS PWA

1. **`mobile-native/` — Betterway OS Native Android App (`com.betterwaymortgages.os`, Expo 58, v4.2.0, `versionCode 50`):**
   - Cloned from `SWKOS/mobile-native/` structure & v4.1.0 polish (always light corporate DIFC look, `update-status` banner, plain-language errors, keyboard/small-phone fit), branded with Betterway's locked DIFC theme (Alabaster `#F1EFE9`, Midnight Navy `#070E1A`, Sovereign Emerald `#0E6954`, Champagne Gold `#D7B158`) and official app icons.
   - Connects strictly to `https://os.betterwaymortgages.ae` via `Authorization: Bearer <token>` (`X-BW-Client: native`, `X-BW-App-Build`).
   - Role-adaptive `NativeTabs` (`Command`/`Today`, `Approvals`/`Tasks`, `Pipeline`, `Team`/`Me`), plus all mortgage screens: Advisor Desk, Mortgage Academy, Mortgage Application detail, Lead detail, 12-Step Pipeline advance, byte-locked 12 CBUAE Calculators (`src/lib/shared/`), Document Scanner/OCR, Geofenced Reception QR Check-in, Field Duty GPS + SOS, Office Board/Expenses/Commissions/Warnings, Digital Business Card, Biometric Lock & Owner approval Face/Fingerprint gate.
2. **`mobile-inside/` — Standalone Betterway Inside Native Android App (`com.betterwaymortgages.inside`, Expo 58, v1.2.1, `versionCode 5`):**
   - Replaces legacy `inside-android/` Java WebView with a **full native Expo 58 + React Native 0.88 app** modeled 1:1 on `SWKOS/mobile-inside/`.
   - Includes custom **Kotlin Foreground SSE Module (`modules/bw-live/android/src/main/java/com/betterwaymortgages/inside/live/`)**: `BwLiveService.kt`, `BwLiveModule.kt`, `BwLiveHttp.kt`, `BwLiveNotifier.kt`, `BwLiveReceiver.kt`, `BwLiveStore.kt`, `IncomingCallActivity.kt` — keeps `GET /api/inside/stream` connected reliably, triggers native lock-screen incoming call UI, supports inline chat reply/mark-read, and sends `/api/inside/live-ack` so FCM push never duplicates.
   - 5 tabs: **Chats** (internal 1:1/group + WhatsApp Business), **Calls** (LiveKit 1:1/group voice/video + Zadarma Cloud PBX dialer/history), **Leads** (Confidential Vault leads with masked call/WA/SMS + remarks + manager masked/unmasked assign), **Desk** (Advisor Desk), **You** (line status, instant alerts, biometric lock, Mortgage Academy, app version, sign out).
   - Retains `FLAG_SECURE` screen-capture protection in Vault screens & Play Store listing assets (`store/icon-512.png`, `store/feature-graphic-1024x500.png`, `PLAY-STORE.md`, linking `https://os.betterwaymortgages.ae/privacy`).
3. **iOS / iPadOS:** Safari -> `https://os.betterwaymortgages.ae` (or `/inside`) -> Share -> **Add to Home Screen**, with iOS 16.4+ Web Push (`public/sw.js`, `public/manifest.webmanifest`, `public/inside-manifest.webmanifest`).

---

## 7. Dual AWS Deployment Architecture & CI/CD

### 7.1 Stack A — AWS Lightsail / UAE EC2 + Docker Compose + Cloudflare Tunnel (`deploy/lightsail/`)
- **Exact `SWKOS` production setup** (`docker-compose.yml` with `betterwayos` + `cloudflared` + `backup` containers, capped json-file logs, `no-new-privileges:true`, `/data` volume, `NODE_OPTIONS=--max-old-space-size=${NODE_HEAP_MB:-512}`).
- **Zero open inbound ports** except SSH; Cloudflare Tunnel routes `os.betterwaymortgages.ae` & `inside.betterwaymortgages.ae` to `http://betterwayos:8080`.
- Connects to **Supabase Postgres** (`DATABASE_URL` session pooler port `5432`, `PG_SCHEMA=betterway`, verified TLS via `PG_CA_CERT`) + nightly logical backup to **Cloudflare R2** + daily 17-sheet Excel backup to Supabase `daily-backups` bucket.
- **Runbook (`docs/DEPLOY-LIGHTSAIL.md` & `docs/OPERATIONS-RUNBOOK.md`):** Supports both AWS Lightsail (Stockholm/Mumbai, ~\$10–\$20/mo) and **AWS EC2 `t3.medium` in UAE `me-central-1`** (~\$32/mo, full UAE data residency) with identical 2-command updates (`git pull` + `docker compose --env-file ../../.env up -d --build`).

### 7.2 Stack B — AWS ECS Fargate UAE `me-central-1` (`infra/aws/`)
- Updated `infra/aws/betterway-os-ecs.yaml` (CloudFormation) tailored for the new Fastify + Chromium container on port `8080`:
  - 2-AZ VPC in `me-central-1`, ACM TLS cert, ALB locked strictly to Cloudflare IPv4 ranges + `X-Betterway-Edge-Secret` origin lock, ECS Fargate (2–6 tasks, 1 vCPU / 2 GB RAM for Chromium PDF headroom, CPU autoscaling, healthcheck `/api/health`), ECR repository, AWS Secrets Manager JSON hydration (`scripts/start-server.mjs`), CloudWatch logs, and GitHub OIDC deploy role.
  - Note on scheduler: sets `SCHEDULER_ENABLED=false` on multi-task ECS web services and runs scheduled jobs (weekday EIBOR sync, daily backup, alerts) via GitHub Actions cron or a single dedicated ECS scheduled task so jobs never execute twice.
- Automated `.github/workflows/deploy-ecs.yml` (manual + optional tag/main trigger via OIDC `AWS_ROLE_TO_ASSUME`) building and pushing to ECR and rolling out ECS with health-check verification.

### 7.3 Unified CI/CD Workflows (`.github/workflows/`)
1. `ci.yml`: Node 22 + `poppler-utils` + `tesseract-ocr` -> `npm audit --omit=dev --audit-level=high` -> `typecheck` -> `build` -> unit/domain tests (all 2026 CBUAE formulas, eligibility, proposals, calculators, statutory XML/WPS, docs-hygiene, mobile shared-math drift check) -> Playwright desktop & mobile UI verification -> full API & security contract suites against **SQLite** AND a live **PostgreSQL 16** service container.
2. `mobile-android.yml`: Builds signed `mobile-native/` APK + Play Store AAB -> `mobile-latest` GitHub Release -> notifies OS update endpoint.
3. `inside-native-build.yml`: Builds signed `mobile-inside/` APK + Play Store AAB -> `inside-latest` GitHub Release -> notifies OS update endpoint.
4. `scheduled-jobs.yml`: Weekdays 12:30 PM & 2:00 PM GST -> `GET /api/v1/rates/cron-sync`.
5. `daily-backup.yml`: Daily 00:00 GST -> 17-sheet Master Excel backup to private Supabase `daily-backups` bucket (no PII artifacts in GitHub).
6. `deploy-ecs.yml`: Builds Docker image -> pushes to AWS ECR -> updates ECS Fargate service in `me-central-1`.

---

## 8. Cutover, Legacy Preservation & Data Migration

1. **Zero-Risk Branching:** Create and preserve branch `legacy/nextjs-v3` at current `BETTERWAYOS` `main` (`aede715`) so the previous Next.js version is permanently archived. Build the v5 SWKOS replica cleanly on branch `feat/swkos-mortgage-replica`, verify 100% green CI (Typecheck + Build + CBUAE Math + Website/Portal Contracts + SQLite + Postgres + Playwright UI), and merge to `main` when ready.
2. **Idempotent Data Migration Tool (`tools/data/migrate-legacy-supabase.ts`):** If the live Supabase project already holds production records in `public.*` (legacy tables `001`–`015`: `users`, `leads`, `mortgage_cases`, `case_logins`, `bank_submissions`, `contacts`, `invoices`, `expenses`, `attendance_events`, `app_settings` office records), running this script once copies and maps them cleanly into the new `betterway.*` schema without mutating or deleting `public.*`.

---

## 9. Resolved Architectural Decisions (Builder Review Sign-Off)

All eight critical engineering boundaries have been settled—three directly from existing `BETTERWAYOS` production rules, and five as explicit architectural calls:

1. **Multi-Task ECS Fargate State & Unified Object Storage *(Builder Call)*:**
   - **Real-time fan-out & rate limits:** Use **PostgreSQL `LISTEN/NOTIFY`** (for cross-task SSE chat, `/api/inside/stream`, `/field-live` broadcasts) and **DB-backed counters** (`app_rate_limits` & `live_ack_tokens` in `betterway.*`) rather than adding Redis/ElastiCache. Works identically on single-node Lightsail/EC2 and 2–6 task ECS Fargate with zero extra AWS infrastructure cost.
   - **Binary file storage:** Use external object storage (**Supabase Storage `client-vault` bucket** by default, or **Cloudflare R2 / AWS S3** via `@aws-sdk/client-s3`) across both AWS stacks so uploads, Co-Borrower KYC checklists, and generated PDFs never rely on ephemeral container disks (local `DATA_DIR/uploads` is used in local dev/SQLite only).
2. **Legacy Supabase Cutover, Password Continuity & Existing Files *(Builder Call)*:**
   - `tools/data/migrate-legacy-supabase.ts` runs as an idempotent upsert during a brief (~5 minute) write-freeze cutover window, preserving sequence counters (`BW-LGN-2026-XXXXXX`, `BW-REF-2026-XXXXXX`) and never modifying or deleting `public.*`.
   - `src/server/auth.ts` includes a **legacy `scrypt` hash compatibility check** so existing staff, active Client Portal single-case logins, and Partner Portal accounts continue signing in seamlessly with zero forced resets.
   - Existing uploaded client documents in Supabase Storage `client-vault` are read **in-place** via their preserved `storage_path` (zero blob re-copying required).
3. **Dual-Owner Governance & Private-Lane Isolation *(Verified from `BETTERWAYOS` code)*:**
   - Preserves Betterway's exact existing rules: **`payout_requests` and `delete_bin_requests` follow 2-of-2 Dual-Owner approval (`PENDING` -> `OWNER_1_APPROVED` -> `APPROVED`)** so both Co-Owners (Warda & Shabib) sign off on permanent deletions and payouts; standard operational/website/master approvals finalize on 1-of-2 Owner sign-off (`decideOwnerApproval`).
   - Private fast-track records (`privacy_fast_track_jobs` and linked private records) carry `private_to_owner_id`: when toggled *"Private to me only"*, they enforce `OWNER_PRIVATE_LOCK` (`403` to the other Co-Owner); when shared, both Owners see them; Combined Accounts & VAT always consolidate both Owners.
4. **Android In-Place Upgrade & Cutover *(Builder Call)*:**
   - Synchronized upgrade for the 9-person team using the existing GitHub Actions signing keystores (`ANDROID_KEYSTORE_BASE64` for `com.betterwaymortgages.os` `versionCode 50+`; `INSIDE_ANDROID_KEYSTORE_BASE64` for `com.betterwaymortgages.inside` `versionCode 5+`) with a clean one-time sign-in.
   - `/api/v1/mobile/update-status` remains wire-compatible with legacy build 48 devices so any un-updated phone immediately displays the upgrade banner and download link.
5. **Bank DSA Commission Split & UAE 5% VAT Precedence *(Verified from `uae-calculators.ts`)*:**
   - `grossBankDsaAed = round(loan * bankDsaPct / 100)` (pre-VAT); `ftaVat5PctAed = round(grossBankDsaAed * 0.05)`; `totalBankInvoiceAed = grossBankDsaAed + ftaVat5PctAed`.
   - Advisor share and 3rd-party Referral Partner share are both calculated on **pre-VAT `grossBankDsaAed`** (capped at 100% combined; `houseNetAed = grossBankDsaAed - advisorPayoutAed - thirdPartyPayoutAed`), and partner agency payouts are posted as separate supplier bills with VAT applied only if the partner agency is UAE VAT-registered.
6. **`case_logins` Row-Level Isolation vs. Management & `/admin/roles` *(Verified from `case-logins/route.ts`)*:**
   - Exact visibility scopes preserved: `OWNER` -> `OWNER_ALL_COMPANY`, `OPERATIONS_MANAGER` -> `OPERATIONS_TEAM_DESK` (operates bank coordination desk), `TEAM_MANAGER` -> `TEAM_MANAGER_DESK` (advisory desk & online website applications), `ADVISOR` -> `CREATOR_ONLY`.
   - Core security boundaries (`case_logins` creator isolation, `OWNER_PRIVATE_LOCK`, Client/Partner portal scoping, PDPL PII Shield, and Owner-only deletion approval) are **hardcoded non-overridable** even if an administrator edits `/admin/roles`.
7. **LiveKit SFU Topology for ECS Fargate *(Builder Call)*:**
   - `infra/aws/betterway-os-ecs.yaml` stays a clean stateless HTTPS Fargate web template consuming external `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` (via LiveKit Cloud or the standalone `deploy/livekit/` VPS).
8. **Authoritative Scheduler & Backup Ownership *(Builder Call)*:**
   - **GitHub Actions** is the sole authoritative trigger for weekday EIBOR `cron-sync` (`scheduled-jobs.yml`) and daily 00:00 GST 17-sheet Excel backups (`daily-backup.yml`) across **both** AWS stacks.
   - In-process `scheduler.ts` runs only internal non-duplicated timers (sticky-note alarms, follow-up alerts, workflow automation queue, R2 logical DB snapshot) and is gated by `SCHEDULER_ENABLED` (`true` on single-node Lightsail/EC2, `false` on multi-task ECS Fargate).

---

## 10. Left to the Builder

- Exact internal file splitting of route modules, UI sub-components, and seed helpers as long as every entity, route contract, CBUAE formula, UI token, mobile screen, and test contract specified above is satisfied.
- Ordering of implementation phases and test fixture structure inside the implementation plan.
- Generating derived Betterway PNG/WebP icon sizes (e.g., adaptive Android launcher icons, splash screens, 300 DPI PDF letterhead bars) directly from Betterway's locked official `public/brand/` master SVG/PNG files.
