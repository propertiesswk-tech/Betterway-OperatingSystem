# Release History — Betterway OS

Newest entries appear first. Any change that alters runtime behaviour, routes, environment variables, mobile manifests, or deployment topology updates the matching operational doc and adds a line here in the same commit.

---

## December 2026 — Betterway OS v5 (`5.0.0`)

- **One partner application (`src/web/pages/PartnerPortalPage.tsx`, `src/web/pages/partner-portal/ToolsViews.tsx`):** the website now has one partner form where the RERA number is optional (with it the application arrives as a RERA agent, without it as an affiliate). The partner sign-in page has one *Apply to become a partner* link, and refer-and-earn returns one `inviteLink` in place of `agentInviteLink` and `affiliateInviteLink`.
- **Partner Portal for Agents & Affiliates, Plans and Per-Partner Terms (`src/server/routes/partner-portal.ts`, `src/server/domain/partner-portal-insights.ts`, `src/web/pages/partner-portal/`):**
  - Partner registration accepts affiliates (introducers without a RERA card) alongside RERA agents, and an optional `invitedBy` partner code for refer-and-earn.
  - Rebuilt `/partner-portal`: revenue (paid, processing, expected, loan volume), case distribution, monthly activity, conversion, clients with a stage tracker and update requests, payouts with a payout clock and readiness checklist, earnings calculator, bank updates, documents centre, tutorials, refer-and-earn and a personal client link. Each section is gated server-side by the partner's features.
  - Starting plans *RERA Agent Standard* and *Affiliate Standard* (40% of Betterway's bank-paid fee, paid within 14 days) are seeded once, while no plan exists. Approving a partner with no plan assigns the plan marked *Give to New Partners on Approval* for their type.
  - Added `partner_plans`, `partner_announcements` and `partner_resources`, plus per-partner plan, custom payout terms, feature overrides and Betterway contact (`GET`/`PUT /api/v1/partners/:id/terms`). Plans and payout terms are Owner / Office Admin only; every change is audited. Corporate-only payouts and Dual-Owner approval are unchanged. See `docs/WEBSITE_INTEGRATION.md` §1b.
- **Dual AWS Production Stacks, Container Hardening & CI/CD (`deploy/lightsail/`, `infra/aws/`, `.github/workflows/`):**
  - Replaced legacy container/CI definitions with 3-stage `node:22-bookworm-slim` `Dockerfile` (Chromium PDF + Noto/Liberation fonts + Poppler + `curl` `/api/health` check on port `8080`, non-root `node` user, `scripts/start-server.mjs` hydrating `BW_SECRETS_JSON` into `../dist/server/index.mjs`).
  - Added **Stack A (`deploy/lightsail/docker-compose.yml`)**: `betterwayos` (`SCHEDULER_ENABLED=true`) + `cloudflared` outbound Tunnel + Alpine `backup` container with 14-day retention and `no-new-privileges:true`.
  - Updated **Stack B (`infra/aws/betterway-os-ecs.yaml`)**: ECS Fargate UAE (`me-central-1`), port `8080`, `Cpu: 1024` / `Memory: 2048`, `SCHEDULER_ENABLED=false`, `PG_SCHEMA=betterway`, Cloudflare IPv4 ALB allowlist, `X-Betterway-Edge-Secret` Origin Lock, Secrets Manager `BW_SECRETS_JSON`, and GitHub OIDC deploy role.
  - Updated 6 authoritative GitHub Actions workflows (`ci.yml` including `verify-postgres` against `postgres:16` + Playwright UI, `mobile-android.yml` v4.2.0 b50, `inside-native-build.yml` v1.2.1 b5, `deploy-ecs.yml`, `scheduled-jobs.yml` failing loud on missing `CRON_SECRET`, and `daily-backup.yml` running `scripts/daily-backup.ts` to private `daily-backups` bucket with zero GitHub PII artifacts).
  - Updated `src/server/routes/app-download.ts` to advertise canonical package IDs `com.betterwaymortgages.os` (v`4.2.0` build `50`) and `com.betterwaymortgages.inside` (v`1.2.1` build `5`) and accept signed CI release webhooks.
  - Refreshed operational documentation strictly role-only (`README.md`, `SECURITY.md`, `docs/DEPLOY-LIGHTSAIL.md`, `docs/AWS_CLOUDFLARE_DEPLOYMENT.md`, `docs/OPERATIONS-RUNBOOK.md`, `docs/MOBILE-APP.md`, `docs/POSTGRES.md`, `docs/WEBSITE_INTEGRATION.md`, `docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md`, `deploy/livekit/`).
- **Dual Native Android Apps (`mobile-native/` & `mobile-inside/`):**
  - Delivered `mobile-native/` (`com.betterwaymortgages.os` v4.2.0 build 50) with Expo SDK 58, role-adaptive tabs, 12 UAE CBUAE calculators byte-identical to `src/shared/mortgage/`, Advisor Desk, Mortgage Academy, and biometric Dual-Owner approvals.
  - Delivered `mobile-inside/` (`com.betterwaymortgages.inside` v1.2.1 build 5) with native Kotlin `BwLiveService` foreground SSE + `live-ack`, LiveKit lock-screen `IncomingCallActivity`, Zadarma Cloud PBX dialer, and ref-counted `FLAG_SECURE` on all Client Vault screens.
- **Full Vite 7 + React 19 + Fastify 5 + Dual SQLite/PostgreSQL Migration:**
  - Migrated full backend to Fastify 5 (`src/server/`), synchronous `PgConn` PostgreSQL worker bridge (`src/server/pgbridge.ts`, schema `betterway`), DB-backed multi-task `app_rate_limits`, `live_ack_tokens`, `pgPubSub`, headless Chromium PDF studio (40+ templates), 17-sheet role-scoped Master Excel backup (`buildMasterBackupWorkbook`), and Sovereign DIFC Web SPA (`src/web/`).
  - Provided idempotent legacy public-schema migration CLI (`tools/data/migrate-legacy-supabase.ts`) preserving `scrypt` password hashes and enforcing password-fingerprint (`pv`) session revocation.

---

## November 2026 — Foundation & Governance Baseline

- Locked Sovereign DIFC design system tokens (`#F1EFE9`, `#FFFFFF`, `#070E1A`, `#0E6954`, `#D7B158`), corporate credentials (Dubai DET Licence `1193921`, DUL `CC5804`), and CBUAE 2026 eligibility formulas.
- Established Co-Owner equality, Privacy Fast Track (`private_to_owner_id`), 2-of-2 Dual-Owner purge/payout quorum, UAE PDPL `scrubPiiForLlm()` redaction, and role-only repository documentation rules.
