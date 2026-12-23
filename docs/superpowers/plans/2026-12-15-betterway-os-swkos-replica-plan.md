# Betterway OS v5 (100% SWKOS Engine Replica for Dubai Mortgages) Implementation Plan

> **Kept as history.** This is the plan of 15 December 2026, before the work was done. Versions, addresses, hosting and file names have changed since. For how things are now, start at the [README](../../../README.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `swkpropertiesuae/BETTERWAYOS` on `feat/swkos-mortgage-replica` as a 100% architectural, UI/UX, dual-Android-app, and AWS-deployment replica of `swkpropertiesuae/SWKOS`, tailored completely to Dubai mortgage brokerage while preserving 100% of Betterway's locked DIFC brand, 2026 CBUAE mortgage math, 24-bank/12-bank proposal engines, live EIBOR sync, Dual-Owner governance, and live `betterwaymortgages.ae` website/portal API contracts.

**Architecture:** Transplant `SWKOS`'s Vite 7 + React 19 + React Router 7 + Fastify 5 + 150-entity metadata engine + dual SQLite/PostgreSQL (`pgbridge.ts`, schema `betterway`) + Playwright Chromium PDF runtime + dual native Expo 58 Android apps (`mobile-native/` & `mobile-inside/` with custom Kotlin foreground SSE service `BwLiveService`). Replace all real-estate brokerage entities/routes/screens with Betterway's Dubai mortgage domain, dress the exact SWKOS layout in Betterway's locked Sovereign DIFC palette, add multi-task ECS Fargate Postgres `LISTEN/NOTIFY` + unified Supabase Storage/R2 object storage, and ship both AWS Lightsail/EC2 Docker+Cloudflare Tunnel (`deploy/lightsail/`) and AWS ECS Fargate UAE `me-central-1` (`infra/aws/`) stacks.

**Tech Stack:** Node.js `>=22`, TypeScript 5.9, Vite 7, React 19, React Router 7, TanStack Query 5, Tailwind CSS v4, Motion 14, Fastify 5, `better-sqlite3` + `pg` (`pgbridge.ts`), Zod 4, Playwright Chromium, `exceljs`, `pdf-lib`, `docx`, LiveKit, Zadarma Cloud PBX v9, Expo SDK 58 / React Native 0.88 + Kotlin (`mobile-native/`, `mobile-inside/`), Docker, AWS Lightsail/EC2 + Cloudflare Tunnel, AWS ECS Fargate CloudFormation (`me-central-1`), GitHub Actions.

**Spec:** [`docs/superpowers/specs/2026-12-15-betterway-os-swkos-replica-design.md`](../specs/2026-12-15-betterway-os-swkos-replica-design.md)

---

## Global Constraints

- **Git Safety:** Legacy Next.js v3 MUST remain preserved at branch `legacy/nextjs-v3` (`aede715`); all new work executes on `feat/swkos-mortgage-replica` without rewriting `main` until the full verification gate passes.
- **Node & Package Floors:** Node `>=22.0.0`, ESM (`"type": "module"`), Android `minSdkVersion 26`, `targetSdkVersion 36`, `com.betterwaymortgages.os` `versionCode >= 50`, `com.betterwaymortgages.inside` `versionCode >= 5`.
- **Locked Brand Identity (`v4.1.0-sovereign-difc`):** Official sculpted emerald-gold `b` house logo from `public/brand/` (never SWK logos or retired squircle kit); Light tokens: Alabaster `#F1EFE9`, Card `#FFFFFF`, Midnight Navy `#070E1A`, Sovereign Emerald `#0E6954`, Champagne Gold `#D7B158`; Dark tokens: `#070E1A` / `#0C1524` / `#179373` / `#D7B158`.
- **Locked Corporate Credentials:** `Betterway Mortgage Broker L.L.C` (Trading as `Betterway Mortgages`), DET Licence `1193921`, DUL `CC5804`, `AED 0 Client Broker Fee`, `Office 603, B1, Abdulla Ali Hamad Saeed Bu Haleeba Building, Umm Hurair 2, Dubai, UAE`, `+971 55 155 4680`, `info@betterwaymortgages.com`, `https://os.betterwaymortgages.ae`, `https://betterwaymortgages.ae`.
- **Zero-SWK-Leakage & Docs Hygiene:** Zero `SWK`, `Al Saqr`, `51517`, `Ejari`, `Form A`, `Trakheesi`, or SWK staff names in any UI, template, PDF, API response, mobile app, or doc; `README.md` and `docs/**` name **roles only** (never personal staff names, emails, or account handles).
- **Zero Mock Data in Production & Production Demo Lockdown:** Production (`NODE_ENV=production`) seeds statutory UAE reference data + 24 banks + 60 communities + 40 templates only, refuses demo sign-in (`403`), and never falls back to temp files when `DATABASE_URL` is configured.
- **Non-Overridable Security Locks:** `case_logins` creator/desk isolation, `OWNER_PRIVATE_LOCK` (`private_to_owner_id`), 2-of-2 Dual-Owner approval on `delete_bin_requests` & `payout_requests`, isolated Client/Partner portal cookies, and PDPL PII Shield before external LLM calls cannot be disabled via `/admin/roles`.

---

## Review Focus

1. **Multi-task ECS Fargate SSE & `live-ack` deduplication across 2+ containers:** When a chat message or incoming call hits Task A while the user's SSE stream or `/api/inside/live-ack` hits Task B, messages must still fan out via Postgres `LISTEN/NOTIFY` and FCM push must not duplicate (`tests/ecs-multitask-state.ts`, Task 3).
2. **`betterwaymortgages.ae` HMAC signature & replay-window enforcement:** Invalid `x-betterway-signature`, expired `x-betterway-relay-ts` (>5 min), or missing `BW_INTAKE_HMAC_SECRET` in production must fail closed (`401`/`403`) while valid signed intake payloads create leads/case logins and set `bw_client_portal_session` (`tests/website-compat.ts`, Task 4).
3. **2026 CBUAE boundary inputs & co-borrower parity:** Self-employed >20% YoY net-profit decline (uses lower recent year), director salary excluded from 12M CTO method, 15% non-resident haircut default, AED 5M LTV cliff (80% -> 70% expat, 85% -> 75% national), credit-card 5% limit DBR remediation, and pre-VAT Bank DSA split capping (`advisor + partner <= 100%`) (`tests/cbuae-mortgage-math.ts`, Task 2).
4. **Dual-Owner 2-of-2 quorum & `OWNER_PRIVATE_LOCK` isolation:** One Owner approving a delete bin or payout request transitions only to `OWNER_1_APPROVED` (same Owner cannot approve twice; second Owner finalizes `APPROVED`), and a Co-Owner private fast-track deal (`private_to_owner_id`) returns `403 OWNER_PRIVATE_LOCK` to the other Co-Owner (`tests/dual-owner-isolation.ts`, Task 3).
5. **Legacy `scrypt` password continuity & `public.*` non-destructive migration:** Existing Next.js v3 password hashes authenticate seamlessly in Fastify `src/server/auth.ts`, `migrate-legacy-supabase.ts` runs idempotently without mutating `public.*`, and `BW-LGN-2026-*` sequences never collide (`tests/legacy-migration-auth.ts`, Task 5).

---

## File Structure Decomposition

- **Engine Core (`src/server/{index,app,config,db,pgbridge,schema,engine,auth,seed,scheduler}.ts`):** Transplanted from `SWKOS`, extended with PG `LISTEN/NOTIFY` bus (`src/server/lib/pg-pubsub.ts`), DB-backed rate-limit/live-ack store, legacy `scrypt` verifier, unified Supabase Storage/R2 adapter (`src/server/integrations/storage.ts`), and `X-Betterway-Edge-Secret` origin-lock hook.
- **Shared Mortgage Domain (`src/shared/mortgage/`):** Verbatim ported pure TypeScript modules (`cbuae-math.ts`, `eligibility.ts`, `credit-desk.ts`, `uae-calculators.ts`, `banks.ts`, `proposal-rates.ts`, `proposal-sheet.ts`, `live-eibor-engine.ts`, `bank-rate-sheet-sync.ts`, `live-rates.ts`, `workflow.ts`, `statutory.ts`, `document-studio-templates.ts`, `kyc-templates.ts`, `communities.ts`, `demo-scenarios-catalog.ts`).
- **Entity DSL (`src/shared/entities/`):** Platform, Masters, CRM, Mortgage Core (`mortgage.ts`), Closing & Disbursal (`disbursal.ts`), Banks & Rates (`banking.ts`), Partner Portal (`partners.ts`), Finance, People/HR, Work/Automations, Compliance, Studio, Website, Enterprise.
- **Compatibility & Domain Routes (`src/server/routes/`):** All SWKOS engine routes adapted to Dubai mortgages + explicit `/api/v1/*` compatibility modules (`website-compat.ts`, `client-portal.ts`, `partner-portal.ts`, `hikvision.ts`, `rates.ts`, `case-logins.ts`, `advisor-desk.ts`, `mortgage-desk.ts`).
- **Web SPA (`src/web/`):** Exact SWKOS Shell, Launcher, Owner Home, Decisions, Entity CRUD, Work/Automations, Studio, Inside App + dedicated Betterway Mortgage workbenches (`AdvisorDeskPage`, `MortgageDeskPage`, `CoordinatorPage`, `PipelinePage`, `SalesDisbursalPage`, `OwnerSuitePage`, `CalculatorsPage`, `AcademyPage`, `PartnerAgentsPage`, `ClientPortalPage`, `DigitalCardsPage`, `FieldLiveMapPage`), styled via Locked Sovereign DIFC `tokens.css`.
- **Native Android Apps (`mobile-native/`, `mobile-inside/`):** Two Expo 58 / RN 0.88 apps — `Betterway OS` (v4.2.0 build 50+) & `Betterway Inside` (v1.2.1 build 5+ with Kotlin `modules/bw-live/`).
- **AWS Infrastructure & CI (`deploy/lightsail/`, `deploy/livekit/`, `infra/aws/`, `.github/workflows/`):** Dual AWS stacks + 6 GitHub Actions workflows.

---

## Task 1: Foundation Engine Transplant, Locked DIFC Brand Assets & Staff Governance

**Files:**
- Preserve from `legacy/nextjs-v3`: `public/brand/**`, `public/banks/**`, `public/staff/**`, `public/images/**`, `public/projects/**`, `public/academy/**`, `print-kits/**`, `tools/hikvision-relay/**`
- Create/Replace from `SWKOS` baseline: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `components.json`, `start.sh`, `src/server/{index,config,db,pgbridge,util,settings,lib/net-guard,lib/friendly-errors}.ts`, `src/web/{main,index.css,styles/**}`
- Create: `src/shared/bw-staff-access.ts`, `src/shared/corporate-footer.ts`, `src/web/lib/brand.ts`, `src/web/components/BwBrand.tsx`, `public/privacy.html`, `public/manifest.webmanifest`, `public/inside-manifest.webmanifest`, `public/sw.js`
- Test: `tests/brand-governance.ts`

**Interfaces:**
- Produces:
  - `src/shared/bw-staff-access.ts`: `BW_STAFF_ACCOUNTS`, `BW_OWNERS`, `isOwnerBwUser(u)`, `canAccessAdminLogic(u)`, `canUseAdvisorDesk(u)`, `canAccessClientVault(u)`, `canPrintReceptionQr(u)`, `canAccessFieldLiveMap(u)`, `canAccessMasterLog(u)`, `getCaseLoginScope(u): 'OWNER_ALL_COMPANY' | 'OPERATIONS_TEAM_DESK' | 'TEAM_MANAGER_DESK' | 'CREATOR_ONLY'`
  - `src/shared/corporate-footer.ts`: `BW_COMPANY_NAME`, `BW_DET_LICENCE`, `BW_DUL_NUMBER`, `BW_BRAND_COLORS`, `corporateFooterDetails(s)`, `corporatePdfFooter(s, opts)`
  - `src/web/lib/brand.ts`: `BRAND`, `BRAND_VERSION`

- [ ] **Step 1: Snapshot & preserve Betterway brand/domain static assets before engine transplant**
  Ensure `legacy/nextjs-v3` exists at `aede715`, stage Betterway's `public/{brand,banks,staff,images,projects,academy,fonts}`, `print-kits/`, and `tools/hikvision-relay/` safely, and transplant the `SWKOS` Vite 7 + Fastify 5 scaffold (`package.json` renamed `betterway-mortgages-os` v`5.0.0`, adding `exceljs`, `livekit-server-sdk`, `vitest`, `@supabase/supabase-js` for Storage/migration compatibility).
- [ ] **Step 2: Write failing governance & brand test (`tests/brand-governance.ts`)**
  Assert: `BW_STAFF_ACCOUNTS` has exactly 9 accounts across 7 roles with 2 `OWNER` accounts (`warda@betterwaymortgages.com`, `shabib@betterwaymortgages.com`), `BW_DET_LICENCE === '1193921'`, `corporatePdfFooter({})` contains `Betterway Mortgage Broker L.L.C` and `1193921` and zero occurrences of `SWK` or `51517`, and `src/web/styles/tokens.css` defines `--bw-bg: #f1efe9`, `--bw-primary: #0e6954`, `--bw-panel: #070e1a`, `--bw-gold: #d7b158`.
- [ ] **Step 3: Run test to verify failure**
  Run: `npx tsx tests/brand-governance.ts` -> Expected: FAIL (missing modules).
- [ ] **Step 4: Implement `bw-staff-access.ts`, `corporate-footer.ts`, `brand.ts`, `BwBrand.tsx`, Locked DIFC `tokens.css`, PWA manifests & `/privacy.html`**
  Wire `BRAND` strictly to Betterway's locked official `public/brand/betterway-logo-horizontal-{light,dark}-transparent.svg` and `betterway-icon.svg`. Install dependencies (`npm.cmd ci` / `npm.cmd install`).
- [ ] **Step 5: Run test and verify PASS**
  Run: `npx tsx tests/brand-governance.ts` -> Expected: PASS.
- [ ] **Step 6: Commit**
  `git commit -m "feat(core): transplant SWKOS Vite+Fastify engine with locked Betterway DIFC brand & dual-owner governance"`

---

## Task 2: Port Locked 2026 Dubai Mortgage Domain Engines & Verification Suite

**Files:**
- Create (ported verbatim from `legacy/nextjs-v3` with updated internal import paths):
  - `src/shared/mortgage/types.ts`
  - `src/shared/mortgage/cbuae-math.ts`
  - `src/shared/mortgage/eligibility.ts`
  - `src/shared/mortgage/credit-desk.ts`
  - `src/shared/mortgage/uae-calculators.ts`
  - `src/shared/mortgage/banks.ts`
  - `src/shared/mortgage/proposal-rates.ts`
  - `src/shared/mortgage/proposal-sheet.ts`
  - `src/shared/mortgage/live-eibor-engine.ts`
  - `src/shared/mortgage/bank-rate-sheet-sync.ts`
  - `src/shared/mortgage/live-rates.ts`
  - `src/shared/mortgage/workflow.ts`
  - `src/shared/mortgage/statutory.ts`
  - `src/shared/mortgage/document-studio-templates.ts`
  - `src/shared/mortgage/kyc-templates.ts`
  - `src/shared/mortgage/communities.ts`
  - `src/shared/mortgage/demo-scenarios-catalog.ts`
  - `src/shared/academy/mortgage-academy.ts` + `mortgage-academy-library.json`
- Test: `tests/cbuae-mortgage-math.ts`

**Interfaces:**
- Produces: Pure TypeScript exports consumed by Fastify API routes, React Web workbenches, and byte-synced into `mobile-native/src/lib/shared/` (`assessBorrowerEligibility`, `calcAmortizationSummary`, `calcUpfrontCashToClose`, `calcBuyoutAndEquityRelease`, `calcAdvisorTools`, `buildThreeBankProposal`, `PROPOSAL_BANKS`, `UAE_PARTNER_BANKS`, `PIPELINE_STAGES`, `CORE_DOCUMENT_CHECKLIST`, `buildDualApplicantChecklist`, `validateCorporateAccountChannel`, `generatePintAeXml`, `generateGoAmlXml`, `generateMohreWpsSif`, `calculateUaeEosbGratuity`, `DOCUMENT_STUDIO_TEMPLATES`).

- [ ] **Step 1: Write failing CBUAE, Proposal, Calculator & Statutory test (`tests/cbuae-mortgage-math.ts`)**
  Pin all Review Focus #3 edge cases:
  - Self-Employed 2Y Audited Net Profit with >20% YoY decline uses the lower recent year.
  - Self-Employed 12M CTO excludes director salary from double counting and applies 9 UAE industry margins.
  - Non-Resident defaults to 15% foreign tax/FX haircut and 60% LTV cap (50% off-plan).
  - Expat ready first-home LTV drops from 80% (<= AED 5M) to 70% (> AED 5M); UAE National 85% -> 75%.
  - Credit card 5% DBR limit impact and stressed EMI (`offeredRate + 2.00%`) at 50% DBR ceiling.
  - Pre-VAT Bank DSA commission split (`advisor + partner <= 100%`, 5% FTA VAT added on bank invoice).
  - Statutory validators: rejects personal IBAN/account strings, validates 23-char UAE IBAN MOD-97, generates valid PINT AE XML, goAML XML, MOHRE WPS `.SIF`, and EOSB gratuity.
  - Confirms 24 banks, 12 proposal banks, 60 communities, 12 pipeline stages, and 40 document studio templates.
- [ ] **Step 2: Run test to verify failure**
  Run: `npx tsx tests/cbuae-mortgage-math.ts` -> Expected: FAIL.
- [ ] **Step 3: Port all 18 mortgage domain & academy modules from `legacy/nextjs-v3` into `src/shared/mortgage/` and `src/shared/academy/`**
  Update imports cleanly to relative/alias `@shared/mortgage/*` with zero Next.js runtime dependencies (`next/server` etc. removed from shared pure modules).
- [ ] **Step 4: Run test to verify PASS**
  Run: `npx tsx tests/cbuae-mortgage-math.ts` -> Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(mortgage): port locked 2026 CBUAE, 24-bank, proposal, EIBOR, statutory & academy engines"`

---

## Task 3: Mortgage-Native Entity DSL, Schema, Multi-Task PG PubSub, Storage Adapter & Dual-Owner Isolation

**Files:**
- Create: `src/shared/entities/{index,platform,masters,crm,banking,mortgage,disbursal,partners,finance,people,ops,automation,compliance,work,enterprise,studio,website,bw-extras}.ts`
- Create/Adapt: `src/server/{schema,engine,auth,seed,scheduler}.ts`, `src/server/lib/pg-pubsub.ts`, `src/server/integrations/storage.ts`
- Test: `tests/dual-owner-isolation.ts`, `tests/ecs-multitask-state.ts`

**Interfaces:**
- Consumes: `src/shared/bw-staff-access.ts`, `src/shared/mortgage/*`
- Produces:
  - `ENTITIES`, `ENTITY_LIST`, `validateMeta()` (zero real-estate brokerage entities; full mortgage entity set)
  - `syncSchema()`, `seedReference()` (Zero-Mock-Data production seed: 24 UAE banks, 60 communities, UAE COA/VAT, 40 mortgage doc templates, 9 staff accounts with env/one-time passwords)
  - `verifyPassword(plain, storedHash)` supporting both SWKOS `scrypt` and legacy Next.js v3 `scrypt` formats
  - `decideDualOwnerApproval(id, user, decision, note)` enforcing 2-of-2 (`PENDING` -> `OWNER_1_APPROVED` -> `APPROVED`) for `delete_bin_requests` and `payout_requests`, and 1-of-2 for standard operational approvals
  - `pgPubSub.publish(channel, payload)` / `pgPubSub.subscribe(channel, fn)` (PG `LISTEN/NOTIFY` when `DATABASE_URL` is set, local `EventEmitter` on SQLite)
  - `storage.putObject / getSignedUrl / getStream / deleteObject` supporting Supabase Storage (`client-vault`), Cloudflare R2 / S3, and local dev `DATA_DIR/uploads`

- [ ] **Step 1: Write failing tests (`tests/dual-owner-isolation.ts` & `tests/ecs-multitask-state.ts`)**
  - Test `validateMeta()` returns 0 errors and zero real-estate keys (`mandates`, `leases`, `pdc_cheques`, `portal_listings`, `ejari`).
  - Test Review Focus #4: Owner 1 approving a `delete_bin_request` or `payout_request` yields `OWNER_1_APPROVED`; same Owner attempting second approval returns `409`; Owner 2 finalizes `APPROVED`; `privacy_fast_track_jobs` with `private_to_owner_id` returns `403 OWNER_PRIVATE_LOCK` to the other Co-Owner; `ADVISOR` cannot view another advisor's `case_logins` while `OPERATIONS_MANAGER` and `TEAM_MANAGER` get desk visibility.
  - Test Review Focus #1: DB-backed `app_rate_limits` and `live_ack_tokens` prevent duplicate FCM pushes across two independent instances sharing one DB; `pgPubSub` delivers cross-subscriber events.
- [ ] **Step 2: Run tests to verify failure**
  Run: `npx tsx tests/dual-owner-isolation.ts && npx tsx tests/ecs-multitask-state.ts` -> Expected: FAIL.
- [ ] **Step 3: Implement Mortgage Entity DSL, `schema.ts` migrations (incl. `app_rate_limits`, `live_ack_tokens`, `case_logins`, `case_login_documents`, `case_login_notes`, `advisor_desk_entries`, `eibor_snapshots`, `rate_drafts`), `engine.ts` row-level guards, `auth.ts` (with legacy scrypt shim + `pv` password fingerprint revocation), `pg-pubsub.ts`, `storage.ts`, and `seed.ts`**
- [ ] **Step 4: Run tests to verify PASS**
  Run: `npx tsx tests/dual-owner-isolation.ts && npx tsx tests/ecs-multitask-state.ts` -> Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(db): mortgage-native entity DSL, dual-owner 2-of-2 approvals, case-login isolation & multi-task PG pubsub"`

---

## Task 4: Wire-Compatible External APIs (`betterwaymortgages.ae`, Client/Partner Portals, Hikvision, Live EIBOR & Origin Lock)

**Files:**
- Create: `src/server/app.ts` (Fastify bootstrap, CSP, CORS for `*.betterwaymortgages.ae/.com`, `bw_sid` cookie, `X-BW-Client`, `X-Betterway-Edge-Secret` origin lock, plain-language Zod error handler)
- Create: `src/server/routes/{website-compat,client-portal,partner-portal,hikvision,rates,case-logins,mortgage-desk,advisor-desk}.ts`
- Test: `tests/website-compat.ts`

**Interfaces:**
- Produces exact wire-compatible HTTP routes:
  - `GET /api/health` -> `{ status: 'operational', ... }`
  - `POST /api/v1/intake/leads`, `POST /api/v1/intake/applications` (HMAC `x-betterway-signature` + signed IP relay + 5/15m DB rate limit)
  - `POST /api/v1/portal/auth`, `GET /api/v1/portal/me`, `POST /api/v1/portal/notes`, `POST /api/v1/portal/documents/file` (`bw_client_portal_session`, 10 MB magic-byte validation, `sanitizeCaseLoginForClient`)
  - `POST /api/v1/partner-portal/{register,auth,referrals}`, `GET /api/v1/partner-portal/me` (`bw_partner_session`, masked first-name + stage + payout only)
  - `POST /api/v1/case-logins/bank-mail-webhook`, `POST /api/v1/attendance/hikvision`
  - `GET /api/v1/rates/{live,cron-sync}`, `GET /api/v1/public/{rates,cms,vcard/:slug}`, `GET /api/v1/mobile/update-status`
  - `/api/advisor-desk/{meta,today,entries}` & `/api/mortgage-desk/*`

- [ ] **Step 1: Write failing contract test (`tests/website-compat.ts`)**
  Pin Review Focus #2:
  - Reject unsigned / bad-HMAC / stale-timestamp (>5m) requests to `/api/v1/intake/leads` & `/api/v1/intake/applications` with `401`/`403`.
  - Valid signed `/api/v1/intake/applications` creates lead + `case_login` at `02_ELIGIBILITY`, provisions Client Portal session (`bw_client_portal_session`), and `GET /api/v1/portal/me` returns strictly sanitized single-case data (no internal notes, no other clients).
  - Partner registration -> approval -> login -> referral -> `GET /api/v1/partner-portal/me` exposes first name + stage + payout only.
  - `POST /api/v1/attendance/hikvision` verifies `BW_HIKVISION_HMAC_SECRET` and records `CHECK_IN` / `DOOR_REENTRY`.
  - `GET /api/v1/rates/cron-sync` rejects missing `CRON_SECRET` (`401`).
  - When `BW_CLOUDFLARE_EDGE_SECRET` is set, non-health requests without matching `X-Betterway-Edge-Secret` return `403 ORIGIN_LOCKED`, while `/api/health` returns `200`.
- [ ] **Step 2: Run test to verify failure**
  Run: `npx tsx tests/website-compat.ts` -> Expected: FAIL.
- [ ] **Step 3: Implement `app.ts` and all 8 compatibility & core mortgage route modules**
- [ ] **Step 4: Run test to verify PASS**
  Run: `npx tsx tests/website-compat.ts` -> Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(api): add wire-compatible website intake, client/partner portals, Hikvision, EIBOR cron & mortgage desk APIs"`

---

## Task 5: Complete Fastify Backend Suite, Letters & Templates Chromium PDFs, 17-Sheet Backup & Legacy Migration Script

**Files:**
- Create/Adapt from `SWKOS/src/server/routes/` (rebranded 100% for Dubai mortgages, zero real-estate routes):
  - `auth.ts`, `meta.ts`, `crud.ts`, `panel.ts`, `files.ts`, `sync.ts`, `layout.ts`, `ui-preferences.ts`, `admin.ts`, `demo.ts`, `app-download.ts`, `owner-home.ts`, `owner-suite.ts`, `bw-ops.ts`, `enterprise.ts`, `seal-approvals.ts`, `home-board.ts`, `work.ts`, `task-followups.ts`, `daily.ts`, `field-gps.ts`, `finance.ts`, `commissions.ts`, `compliance.ts`, `aml.ts`, `insights.ts`, `integrations.ts`, `email.ts`, `chat.ts`, `inside-app.ts`, `mobile-v1.ts`, `pbx.ts` (Zadarma Cloud PBX v9), `push.ts`, `omni-ai.ts` (with PDPL PII Shield), `studio.ts` (40 mortgage templates + Chromium PDF), `utilities.ts`, `search-unified.ts`, `ocr.ts`, `academy.ts`, `crm-vault.ts`, `website.ts`, `partners.ts`
- Create: `src/server/lib/pii-shield.ts`, `src/server/lib/pdf-chromium.ts`, `src/server/domain/master-workbook.ts` (17-sheet Excel backup), `tools/data/migrate-legacy-supabase.ts`
- Test: `tests/legacy-migration-auth.ts`, `tests/api-smoke-mortgage.ts`

**Interfaces:**
- Produces: Complete `/api/*` + `/api/v1/*` + `/api/inside/*` Fastify surface, 17-sheet role-scoped sanitized Excel export, Chromium PDF letterhead renderer with View/Hide/Edit flags, and idempotent `migrateLegacySupabase(sourcePool, targetDb)` preserving `public.*` untouched.

- [ ] **Step 1: Write failing tests (`tests/legacy-migration-auth.ts` & `tests/api-smoke-mortgage.ts`)**
  - Pin Review Focus #5: legacy `scrypt` password hashes authenticate cleanly; `migrateLegacySupabase` runs twice idempotently with zero duplicate rows and advances `BW-LGN-2026-*` sequences past max legacy ID.
  - Smoke test full Fastify server boot on SQLite: login -> `/api/meta` -> `/api/owner/home` -> `/api/decisions` -> `/api/advisor-desk/today` -> `/api/mortgage-desk` -> `/api/inside/bootstrap` -> `/api/studio` (40 templates) -> `/api/academy` -> `/api/e/mortgage_cases` CRUD -> `/api/utilities/master-backup-excel`.
- [ ] **Step 2: Run tests to verify failure**
  Run: `npx tsx tests/legacy-migration-auth.ts && npx tsx tests/api-smoke-mortgage.ts` -> Expected: FAIL.
- [ ] **Step 3: Port & mortgage-adapt all Fastify route modules, PDPL PII Shield, Chromium PDF letterhead engine, 17-sheet workbook, and `migrate-legacy-supabase.ts`**
  Mount all routes in `src/server/app.ts` and register non-duplicated timers in `src/server/scheduler.ts` (gated by `config.schedulerEnabled`).
- [ ] **Step 4: Run tests to verify PASS**
  Run: `npx tsx tests/legacy-migration-auth.ts && npx tsx tests/api-smoke-mortgage.ts` -> Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(server): complete mortgage Fastify API suite, Chromium PDF Studio, 17-sheet backup & legacy migration"`

---

## Task 6: Web OS UI Shell, Locked DIFC Theme, All Mortgage Workbenches & Standalone `/inside`

**Files:**
- Create/Adapt from `SWKOS/src/web/`:
  - Core shell & styling: `App.tsx`, `components/Shell.tsx`, `components/HomeBoard.tsx`, `components/HomeExpenseSheet.tsx`, `components/NoticePanel.tsx`, `components/CustomiseUiDrawer.tsx`, `components/PageSectionEditor.tsx`, `components/MobileTabBar.tsx`, `components/ui/CorporatePrimitives21.tsx`, `bw/nav.ts` (6 Mortgage Launcher Categories)
  - Flagship pages: `pages/Login.tsx` (DIFC Betterway branding + QR login), `pages/Launcher.tsx`, `pages/OwnerHome.tsx` (Dual Owners + UAE E-Invoicing countdown), `pages/DecisionsPage.tsx` (with 2-of-2 Co-Owner badge), `pages/bw/OwnerSuitePage.tsx` (*Warda's Place* / *Shabib's Corner*), `pages/bw/AdvisorDeskPage.tsx`, `pages/bw/MortgageDeskPage.tsx` (3-Bank Proposals PDF/Excel, CBUAE Eligibility, DBR/Statements, Live EIBOR, Valuations), `pages/bw/CoordinatorPage.tsx` (Mortgage Applications + Co-Borrower Parity), `pages/bw/PipelinePage.tsx` (12-Step Mortgage Board + Day Log), `pages/bw/SalesDisbursalPage.tsx`, `pages/bw/CalculatorsPage.tsx` (12 Calculators), `pages/bw/AcademyPage.tsx` (Courses, Quizzes, 6 HD Videos, 12 Objection Sims, 5 Deal Labs, Decks), `pages/bw/PartnerAgentsPage.tsx`, `pages/bw/ClientPortalPage.tsx` (`/portal`), `pages/bw/DigitalCardsPage.tsx` + `/card/:slug`, `pages/bw/ReceptionQrPage.tsx` + `/kiosk`, `pages/bw/FieldLiveMapPage.tsx` (Leadership Leaflet Live Map), `pages/bw/DemoScenariosPage.tsx` (16 Niche Scenarios), `pages/inside/InsideApp.tsx` (Zadarma v9 + LiveKit + WhatsApp + Masked Vault), `pages/PublicAppDownloadPage.tsx` (`/get-app`), `pages/PublicInsideDownloadPage.tsx` (`/get-inside`), plus adapted ERP/CRM/HR/Work/Studio/Admin/CustomList pages.
- Test: `tests/web-ui-playwright.mjs`

**Interfaces:**
- Consumes: All Fastify `/api/*`, `/api/v1/*`, `/api/inside/*` endpoints and `@shared/mortgage/*`
- Produces: Production Vite bundle in `dist/web/` serving desktop & mobile viewports with Locked Sovereign DIFC tokens and zero SWK strings.

- [ ] **Step 1: Write Playwright UI verification test (`tests/web-ui-playwright.mjs`)**
  Boots built server (`dist/server/index.mjs` + `dist/web`) and verifies at both desktop (`1440×900`) and small phone (`360×740`) viewports: Login page renders Betterway DIFC brand, Owner sign-in lands on `/owner` with Decisions + E-Invoicing check, `/home` Launcher renders all 6 mortgage categories, `/advisor-desk`, `/mortgage-desk` (3-bank proposal & CBUAE calculator), `/pipeline` (12 mortgage stages), `/coordinator`, `/academy`, `/inside`, `/get-app`, `/get-inside`, `/privacy`, and zero console errors or `SWK` text occurrences.
- [ ] **Step 2: Implement/adapt Web SPA shell, `bw/nav.ts`, all mortgage workbenches, entity views, studio, and `/inside`**
- [ ] **Step 3: Typecheck and build Web + Server**
  Run: `npm.cmd run typecheck && npm.cmd run build` -> Expected: 0 TS errors, clean `dist/web` and `dist/server/index.mjs`.
- [ ] **Step 4: Run Playwright UI test and verify PASS**
  Run: `node tests/web-ui-playwright.mjs` -> Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(web): complete SWKOS-parity Betterway OS web SPA in locked Sovereign DIFC theme"`

---

## Task 7: Native Android App 1 — `mobile-native/` (`com.betterwaymortgages.os`, Expo 58, v4.2.0, `versionCode 50`)

**Files:**
- Replace legacy `mobile/` with `mobile-native/` modeled 1:1 on `SWKOS/mobile-native/` v4.1.0:
  - `mobile-native/package.json`, `app.json` (`com.betterwaymortgages.os`, scheme `betterwayos`, `version: 4.2.0`, `versionCode: 50`, `minSdkVersion: 26`, `targetSdkVersion: 36`)
  - `mobile-native/src/lib/shared/` (byte-locked sync of `cbuae-math.ts`, `uae-calculators.ts`, `banks.ts`, `workflow.ts`)
  - `mobile-native/src/theme/` (Locked Sovereign DIFC light palette `#F1EFE9` / `#070E1A` / `#0E6954` / `#D7B158`)
  - `mobile-native/src/app/**` (Advisor Desk, Mortgage Academy, Mortgage Application, Lead, 12-Step Pipeline, 12 Calculators, Approvals with biometric gate, Reception QR Check-in, Field Duty GPS + SOS, Office Board/Expenses/Commissions/Warnings, Digital Card, Update Banner)
  - `mobile-native/store/` (Play Store 512px icon, 1024×500 feature graphic, `LAUNCH.md` linking `https://os.betterwaymortgages.ae/privacy`)
- Test: `tests/mobile-native-parity.ts`

- [ ] **Step 1: Write failing parity & math-sync test (`tests/mobile-native-parity.ts`)**
  Assert: `mobile-native/app.json` has `package === 'com.betterwaymortgages.os'`, `versionCode >= 50`, hardcoded server `https://os.betterwaymortgages.ae` (zero Vercel/SWK URLs), byte-identical shared math files vs `src/shared/mortgage/`, and `tsc --noEmit` passes in `mobile-native/`.
- [ ] **Step 2: Build `mobile-native/` from `SWKOS/mobile-native/` + Betterway mortgage screens, DIFC tokens & official icons**
- [ ] **Step 3: Run parity test & mobile typecheck**
  Run: `npx tsx tests/mobile-native-parity.ts` -> Expected: PASS.
- [ ] **Step 4: Commit**
  `git commit -m "feat(mobile-native): upgrade Betterway OS Expo 58 Android app (v4.2.0 build 50) to SWKOS parity"`

---

## Task 8: Native Android App 2 — `mobile-inside/` (`com.betterwaymortgages.inside`, Expo 58, v1.2.1, `versionCode 5` + Kotlin `BwLiveService`)

**Files:**
- Remove legacy Java WebView `inside-android/` and create `mobile-inside/` modeled 1:1 on `SWKOS/mobile-inside/` v1.2.1:
  - `mobile-inside/package.json`, `app.json` (`com.betterwaymortgages.inside`, scheme `betterwayinside`, `version: 1.2.1`, `versionCode: 5`, `minSdkVersion: 26`, `targetSdkVersion: 36`)
  - `mobile-inside/modules/bw-live/android/src/main/java/com/betterwaymortgages/inside/live/`: `BwLiveService.kt`, `BwLiveModule.kt`, `BwLiveHttp.kt`, `BwLiveNotifier.kt`, `BwLiveReceiver.kt`, `BwLiveStore.kt`, `IncomingCallActivity.kt`
  - `mobile-inside/src/app/(app)/(tabs)/`: `index.tsx` (Chats + WhatsApp), `calls.tsx` (LiveKit + Zadarma Cloud PBX), `leads.tsx` (Masked Client Vault with `FLAG_SECURE` + assign), `desk.tsx` (Advisor Desk), `me.tsx` (Line status, Instant Alerts, Biometric Lock, Mortgage Academy, App Version, Sign Out)
  - `mobile-inside/store/` (Play Store assets + `PLAY-STORE.md`)
- Test: `tests/mobile-inside-parity.ts`

- [ ] **Step 1: Write failing parity test (`tests/mobile-inside-parity.ts`)**
  Assert: `inside-android/` removed, `mobile-inside/app.json` has `package === 'com.betterwaymortgages.inside'`, `versionCode >= 5`, Kotlin `BwLiveService.kt` + `IncomingCallActivity.kt` exist under `com.betterwaymortgages.inside.live` with `/api/inside/stream` & `/api/inside/live-ack`, zero `swk` package/domain references, and `mobile-inside` tests/typecheck pass.
- [ ] **Step 2: Build `mobile-inside/` with Kotlin `BwLiveService`, DIFC theme, 5 mortgage tabs & Play Store kit**
- [ ] **Step 3: Run parity test**
  Run: `npx tsx tests/mobile-inside-parity.ts` -> Expected: PASS.
- [ ] **Step 4: Commit**
  `git commit -m "feat(mobile-inside): replace WebView with native Expo 58 Betterway Inside app + Kotlin BwLiveService"`

---

## Task 9: Dual AWS Production Deployment Stacks (`deploy/lightsail/` + `infra/aws/` ECS Fargate), Docker & GitHub Actions CI/CD

**Files:**
- Create/Update:
  - `Dockerfile` (3-stage `node:22-bookworm-slim` + Chromium + `fonts-noto-core` + `poppler-utils` + non-root `node` user + `scripts/start-server.mjs` entrypoint + `HEALTHCHECK /api/health` on port `8080`)
  - `scripts/start-server.mjs` (hydrates AWS Secrets Manager `BW_SECRETS_JSON` before launching `dist/server/index.mjs`)
  - `.env.example` (complete documented contract for both AWS stacks, Supabase Postgres, Cloudflare Tunnel/Edge, Website HMAC, LiveKit, Zadarma, WhatsApp, FCM, VAPID, AI, Hikvision, R2)
  - `deploy/lightsail/docker-compose.yml` (`betterwayos` + `cloudflared` + `backup`, zero open inbound ports)
  - `deploy/livekit/{README.md,setup.sh,docker-compose.yml,livekit.yaml.template,caddy.yaml.template}`
  - `infra/aws/betterway-os-ecs.yaml` (UAE `me-central-1` VPC, Cloudflare-IP-locked ALB, ACM TLS, ECS Fargate 2–6 tasks on port `8080` with 1 vCPU / 2 GB RAM, `SCHEDULER_ENABLED=false`, Secrets Manager, CloudWatch, GitHub OIDC deploy role)
  - `.github/workflows/{ci.yml,mobile-android.yml,inside-native-build.yml,deploy-ecs.yml,scheduled-jobs.yml,daily-backup.yml}`
  - Role-only docs (zero personal staff names): `README.md`, `SECURITY.md`, `docs/DEPLOY-LIGHTSAIL.md`, `docs/AWS_CLOUDFLARE_DEPLOYMENT.md`, `docs/OPERATIONS-RUNBOOK.md`, `docs/MOBILE-APP.md`, `docs/WEBSITE_INTEGRATION.md`, `docs/POSTGRES.md`, `docs/HISTORY.md`
- Test: `tests/infra-and-docs-hygiene.ts`

- [ ] **Step 1: Write failing infra & docs-hygiene test (`tests/infra-and-docs-hygiene.ts`)**
  Assert:
  - `Dockerfile` exposes `8080`, runs non-root, installs Chromium, and healthchecks `/api/health`.
  - `deploy/lightsail/docker-compose.yml` defines `betterwayos`, `cloudflared`, `backup` with `no-new-privileges:true`.
  - `infra/aws/betterway-os-ecs.yaml` targets port `8080`, sets `SCHEDULER_ENABLED=false`, restricts ALB ingress to Cloudflare IPv4 CIDRs, and uses `me-central-1` comments/defaults.
  - All 6 workflow YAMLs exist and parse cleanly; `scheduled-jobs.yml` and `daily-backup.yml` are the sole triggers for EIBOR cron and daily Excel backups.
  - Docs hygiene: `README.md` and `docs/**` contain **zero** personal staff names, zero personal handles, and zero `SWK` / `swkproperties` / `Al Saqr` references.
- [ ] **Step 2: Create Docker, Lightsail/EC2 stack, ECS Fargate CloudFormation, all 6 GitHub workflows, and complete role-only ops docs**
- [ ] **Step 3: Run test to verify PASS**
  Run: `npx tsx tests/infra-and-docs-hygiene.ts` -> Expected: PASS.
- [ ] **Step 4: Commit**
  `git commit -m "feat(infra): add AWS Lightsail/EC2 Docker+Tunnel stack, UAE ECS Fargate CFN, CI/CD & ops runbooks"`

---

## Task 10: Full End-to-End Verification Gate & Zero-Leak Audit

**Files:**
- Create: `tests/run-all.sh`, `tests/zero-swk-leak-audit.ts`
- Verify: entire `feat/swkos-mortgage-replica` branch

- [ ] **Step 1: Run zero-SWK-leak & dead-reference audit (`tests/zero-swk-leak-audit.ts`)**
  Scan `src/`, `public/`, `mobile-native/`, `mobile-inside/`, `deploy/`, `infra/`, `docs/` for any stray `SWK`, `swk.properties`, `swkpropertiesuae`, `Al Saqr`, `51517`, `Ejari`, `Form A`, `Trakheesi`, or retired squircle logo paths. Fix every single finding until 0 remain.
- [ ] **Step 2: Run full typecheck, production build, all domain/security/compat/infra suites, and Playwright desktop + mobile UI verification**
  Run:
  ```powershell
  npm.cmd run typecheck
  npm.cmd run build
  npx tsx tests/brand-governance.ts
  npx tsx tests/cbuae-mortgage-math.ts
  npx tsx tests/dual-owner-isolation.ts
  npx tsx tests/ecs-multitask-state.ts
  npx tsx tests/website-compat.ts
  npx tsx tests/legacy-migration-auth.ts
  npx tsx tests/api-smoke-mortgage.ts
  npx tsx tests/mobile-native-parity.ts
  npx tsx tests/mobile-inside-parity.ts
  npx tsx tests/infra-and-docs-hygiene.ts
  npx tsx tests/zero-swk-leak-audit.ts
  node tests/web-ui-playwright.mjs
  ```
  Expected: **100% PASS** across every single check with zero errors.
- [ ] **Step 3: Final commit & branch readiness summary**
  Ensure clean `git status`, verify `legacy/nextjs-v3` and `main` remain intact, and present deployment instructions for both AWS Lightsail/EC2 and AWS ECS Fargate UAE `me-central-1`.
