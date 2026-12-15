# Betterway OS (v5)

The internal brokerage operating system of **Betterway Mortgage Broker L.L.C** (trading as **Betterway Mortgages**, Dubai DET Licence `1193921`, DUL `CC5804`). Betterway OS v5 powers end-to-end UAE mortgage advisory from lead capture and CBUAE eligibility modeling through 12-stage bank case processing, disbursal, commissions, compliance, HR/WPS payroll, client portal, partner-agent portal, and real-time voice/chat operations.

| Component | Details |
|---|---|
| **Backend & Server** | **Fastify 5** (`src/server/app.ts`, `src/server/index.ts`), **Node.js 22**, port `8080`, bundled to `dist/server/index.mjs` |
| **Web Frontend** | **Vite 7 + React 19 + TypeScript + Tailwind CSS v4** (`src/web/`, built to `dist/web/` and served by Fastify) |
| **Database** | **Dual SQLite / PostgreSQL** (`better-sqlite3` under `DATA_DIR/betterway.db`, or PostgreSQL / Supabase via synchronous worker bridge `src/server/pgbridge.ts` in schema `PG_SCHEMA=betterway`) |
| **Live Address** | `https://os.betterwaymortgages.ae` (behind Cloudflare; public website at `https://betterwaymortgages.ae`) |
| **Deployment Stack A** | AWS Lightsail / UAE EC2 + Docker Compose + Cloudflare Tunnel (`deploy/lightsail/docker-compose.yml`, `SCHEDULER_ENABLED=true`) — see [docs/DEPLOY-LIGHTSAIL.md](docs/DEPLOY-LIGHTSAIL.md) |
| **Deployment Stack B** | AWS ECS Fargate UAE (`me-central-1`) + ALB (Cloudflare IPv4 allowlist + Origin Lock) + Secrets Manager (`infra/aws/betterway-os-ecs.yaml`, `SCHEDULER_ENABLED=false`) — see [docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md) |
| **Native Mobile Apps** | **Betterway OS** (`mobile-native/`, `com.betterwaymortgages.os` v4.2.0 build 50) & **Betterway Inside** (`mobile-inside/`, `com.betterwaymortgages.inside` v1.2.1 build 5 with Kotlin `BwLiveService`); iPhone runs via Safari PWA — see [docs/MOBILE-APP.md](docs/MOBILE-APP.md) |

---

## Local Development & Verification

```bash
npm ci
cp .env.example .env              # Optional: set DATABASE_URL for Postgres, or run on local SQLite (DATA_DIR=./data)
npm run dev                       # Starts Fastify API (8080) and Vite dev server concurrently
npm run typecheck                 # TypeScript strict check
npm run build                     # Builds dist/web and dist/server/index.mjs
npm start                         # Runs production bundle on http://0.0.0.0:8080
```

Offline & E2E test suites:

```bash
npx tsx tests/brand-governance.ts
npx tsx tests/infra-and-docs-hygiene.ts
npx tsx tests/cbuae-mortgage-math.ts
npx tsx tests/dual-owner-isolation.ts
npx tsx tests/ecs-multitask-state.ts
npx tsx tests/website-compat.ts
npx tsx tests/api-smoke-mortgage.ts
npx tsx tests/legacy-migration-auth.ts
npx tsx tests/mobile-native-parity.ts
npx tsx tests/mobile-inside-parity.ts
node tests/web-ui-playwright.mjs
```

> **Production Password Policy:** `src/server/seed.ts` never sets shared default passwords in `NODE_ENV=production`. Either supply `BW_DEFAULT_STAFF_PASSWORD` (12+ characters) or per-role password env vars (`OWNER_PASSWORD`, `OWNER2_PASSWORD`, `ADMIN_PASSWORD`, etc.), or allow initial boot to generate and log a one-time password once per newly created account with `must_change_password = 1`.

---

## Core Functional Modules

- **Co-Owner Command Suite (`/owner`):** Daily operational matrix across leads, enquiries, case logins, pre-approvals, valuations, FOLs, NOCs, disbursals, and commissions; Privacy Fast Track isolated lanes (`private_to_owner_id`); 2-of-2 Dual-Owner approval gates for destructive purges and payouts.
- **Advisor & Mortgage Desks (`/advisor-desk`, `/mortgage-desk`, `/pipeline`, `/coordinator`):** CBUAE 2026 eligibility engine (Salaried, Self-Employed 12M CTO, 2Y Audited Net Profit, Low-Doc, Non-Resident), +2% stressed DBR checks, 3-bank product proposals, Case Logins with optional Co-Borrower parity, and 12-stage workflow progression (`01` Enquiry to `12` Client Care).
- **Document Studio & Utilities (`/studio`, `/calculators`):** 40+ branded mortgage & corporate templates rendered via headless Chromium PDF (`CHROME_PATH=/usr/bin/chromium`) and ExcelJS, 12 UAE CBUAE financial calculators, 17-sheet Master Excel workbook backup (`buildMasterBackupWorkbook`), and UAE PDPL-scrubbed Omni AI utilities.
- **Finance, Compliance & HR (`/finance`, `/commissions`, `/compliance`, `/hr`, `/field`):** FTA VAT 201 tax invoices, bank commission splits, KYC/AML/goAML reporting, Hikvision biometric door attendance, rotating 20s reception QR check-in, field duty GPS & SOS, and MOHRE WPS `.SIF` payroll export.
- **Betterway Inside (`/inside` & `mobile-inside/`):** Real-time 1:1 and group channels over SSE + PostgreSQL Pub/Sub, WhatsApp Business external lines, LiveKit SFU voice/video calls, Zadarma Cloud PBX dialer, and masked Client Vault with Android `FLAG_SECURE` protection.
- **Public Portals (`betterwaymortgages.ae` relay):** Client Portal (`/portal`) isolated to a single Case Login reference and Partner Portal (`/partners/*`) exposing only referral first names, stages, and payout status.

---

## Role-Based Governance

All accounts authenticate with `scrypt`-hashed credentials and carry role claims across seven canonical roles:

`OWNER` (Co-Owner 1 & Co-Owner 2) · `OFFICE_ADMIN` · `TEAM_MANAGER` · `OPERATIONS_MANAGER` · `HR_MANAGER` · `IT_MARKETING` · `ADVISOR`

Capability matrices live in `src/shared/bw-staff-access.ts` and `src/server/engine.ts`. Operational documents in this repository describe **roles only** — never personal staff names, local workstation paths, or external brokerage identifiers.

---

## Operational Documentation Index

| Document | Scope |
|---|---|
| [SECURITY.md](SECURITY.md) | Access model, cryptographic controls, PDPL PII Shield, origin lock, production checklist |
| [docs/DEPLOY-LIGHTSAIL.md](docs/DEPLOY-LIGHTSAIL.md) | Stack A: AWS Lightsail / UAE EC2 + Docker Compose + Cloudflare Tunnel |
| [docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md) | Stack B: AWS ECS Fargate (`me-central-1`) + ALB + Secrets Manager + OIDC deploy |
| [docs/OPERATIONS-RUNBOOK.md](docs/OPERATIONS-RUNBOOK.md) | Day-to-day server operations, password resets, cron jobs, backups & restore |
| [docs/POSTGRES.md](docs/POSTGRES.md) | Dual SQLite/PostgreSQL architecture, `PgConn` worker bridge, TLS & schema `betterway` |
| [docs/MOBILE-APP.md](docs/MOBILE-APP.md) | Dual native Android apps (`mobile-native/` & `mobile-inside/`), Kotlin `BwLiveService`, iPhone PWA |
| [docs/WEBSITE_INTEGRATION.md](docs/WEBSITE_INTEGRATION.md) | Signed intake webhooks, visitor IP relay verification, client & partner portals |
| [docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md](docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md) | Sovereign DIFC brand tokens, corporate credentials, locked CBUAE 2026 formulas |
| [docs/HISTORY.md](docs/HISTORY.md) | Release changelog |
| [deploy/livekit/README.md](deploy/livekit/README.md) | LiveKit Cloud & self-hosted SFU + TURN (`calls.betterwaymortgages.ae`) |
| [tools/hikvision-relay/README.md](tools/hikvision-relay/README.md) | Reception biometric door terminal relay |
