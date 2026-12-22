# Security Policy — Betterway OS v5

## Governance Hierarchy (Co-Owner Equality & Role Isolation)
- **Co-Owners (`OWNER`, two equal accounts):** Hold top-level governance over executive ledgers, Privacy Fast Track (`private_to_owner_id` lane isolation), and Master Log approvals. Destructive Delete Bin purges and payout releases require **2-of-2 approval by both distinct Co-Owner accounts** (`src/server/engine.ts`).
- **Office Administrator (`OFFICE_ADMIN`):** Day-to-day brokerage administration. Master Log changes and public website publishes stage for Co-Owner approval.
- **Management & Advisory Roles:** `TEAM_MANAGER`, `OPERATIONS_MANAGER`, `HR_MANAGER`, `IT_MARKETING`, and `ADVISOR` are strictly enforced server-side via centralized capability checks (`src/shared/bw-staff-access.ts`, `src/server/engine.ts`) and Fastify route pre-handlers (`src/server/app.ts`).
- **Creator Scoping:** Advisors access only their own leads, cases, and Case Logins unless explicitly shared or reassigned by Management or Co-Owners. HR and IT/Marketing accounts have zero pipeline or Client Vault visibility.

---

## Cryptographic, Transport & Application Controls

1. **Password Storage & Complexity:** Per-user salted `scrypt` hashes verified via `crypto.timingSafeEqual` (`src/server/auth.ts`) with constant-time dummy verification for unknown accounts and a 256-character password length guard.
2. **Multi-Task Brute-Force Lockout & Rate Limiting:** Failed sign-ins and sensitive endpoints enforce DB-backed sliding-window counters (`app_rate_limits` in `src/server/lib/pg-pubsub.ts`) shared across all ECS Fargate tasks, locking accounts after repeated failures (`HTTP 423`).
3. **Opaque DB-Backed Session Cookies & Revocation (`bw_sid`):** Staff login issues a 256-bit (`32`-byte `base64url`) opaque session token stored as its SHA-256 hash in the `sessions` table with expiry (`expires_at`) and a keyed password-hash fingerprint (`pv` derived via `APP_SECRET`). Password changes and `revokeOtherSessions()` immediately invalidate every prior token across all tasks. Mutating cookie-authenticated requests enforce `X-BW-Client` header verification (`web` / `mobile` / `native`), while `BW_SESSION_SECRET` signs isolated Client and Partner portal HMAC cookies (`bw_client_portal_session` and `bw_partner_session`).
4. **Cloudflare Origin Lock (`X-Betterway-Edge-Secret`):** In production Stack B (`infra/aws/betterway-os-ecs.yaml`), AWS ALB Security Groups permit TCP 443 exclusively from Cloudflare IPv4 CIDRs, and Fastify's `onRequest` hook (`src/server/app.ts`) rejects any non-`/api/health` request lacking a timing-safe matching `X-Betterway-Edge-Secret` header with `403 ORIGIN_LOCKED`.
5. **Transport & Browser Hardening:** `@fastify/helmet` enforces strict Content-Security-Policy (`frame-ancestors 'self'`, `object-src 'none'`), HSTS in production, `X-Content-Type-Options: nosniff`, prototype-pollution key stripping (`__proto__`, `constructor`, `prototype`), and SSRF blocking (`src/server/lib/net-guard.ts`).
6. **UAE PDPL Privacy & PII Shield:** Client mobile numbers are masked server-side by role (`MASK`), with audited unmask logging. Outbound LLM prompts pass through `scrubPiiForLlm()` (`src/server/lib/pii-shield.ts`) to strip Emirates IDs, IBANs, emails, phone numbers, card numbers, and passport identifiers, and through `hideClientNames()` (`src/server/lib/client-names.ts`) to hide the names of clients on file. Marketing consent is stored only when the person gave it. Field-visit GPS points are deleted after `gps_retention_days` (90).
7. **Webhook & Cron Fail-Closed Authentication:** Website intake (`/api/v1/intake/*`), Hikvision attendance (`/api/v1/attendance/hikvision`), inbound bank mail (`/api/v1/case-logins/bank-mail-webhook`), and mobile release webhooks verify timing-safe SHA-256 HMAC signatures (plus optional 5-minute timestamp replay protection). Scheduled EIBOR sync (`/api/v1/rates/cron-sync`) requires a verified `CRON_SECRET` Bearer token.
8. **Client & Partner Portal Isolation:** Clients see strictly their own Case Login (`sanitizeCaseLoginForClient`), and uploads undergo strict extension, MIME, size (10 MB), and magic-byte validation (`validateClientPortalFile`) into private `client-vault` object storage (`Supabase Storage` or `Cloudflare R2`) with path-traversal rejection. Partner agents view only referral first names, stages, and payout statuses.
9. **Staff File Access (`/api/files/:id`, `/api/v1/files`):** A stored file opens only for people who can open the record it belongs to (`canOpenAttachment` in `src/server/routes/files.ts`, `resolveRecord` in `src/server/routes/record-files.ts`): the same module, advisor row, client scope and HR rules as the record itself. The person who added a file and the Owners can always open it. Chat files open for members of a chat where they were shared, and only a file's uploader (or an Owner) can share it into a chat by id. Anyone else gets "not found". Web pages, SVG, scripts and installers are refused at upload, and any such file already stored is served as a download, never inline. Removing a file needs its uploader, an Owner, or delete permission on its record.
10. **Mobile Privacy (`FLAG_SECURE`):** Betterway Inside (`com.betterwaymortgages.inside`) enforces reference-counted Android `WindowManager.LayoutParams.FLAG_SECURE` via Kotlin `BwLiveModule` across all Client Vault and lead assignment screens, and clears native flags/tokens upon sign-out.
11. **Append-Only Audit Trail:** `audit_log` enforces database `BEFORE UPDATE` and `BEFORE DELETE` immutability triggers (`src/server/schema.ts`) on both SQLite and PostgreSQL.
12. **Encrypted Integration Secrets:** Stored connector secrets are encrypted at rest via AES-256-GCM using `APP_SECRET` (`src/server/settings.ts`). Set `REQUIRE_APP_SECRET=true` in stateless deployments.

---

## Production Deployment Checklist

- Provision unique 32-byte+ random secrets (`openssl rand -hex 32`) for `APP_SECRET`, `BW_SESSION_SECRET`, `BW_CLOUDFLARE_EDGE_SECRET`, `CRON_SECRET`, `BW_INTAKE_HMAC_SECRET`, `BW_CMS_REVALIDATE_SECRET`, `BW_HIKVISION_HMAC_SECRET`, and `BW_BANK_MAIL_WEBHOOK_SECRET`.
- Set `NODE_ENV=production`, `DEMO_ENABLED=false`, `STARTER_DATA=false`, `TRUST_PROXY=true`, `BEHIND_CLOUDFLARE=true`, and `COOKIE_SECURE=true`.
- On stateless ECS Fargate tasks, set `REQUIRE_DATABASE_URL=true` and `SCHEDULER_ENABLED=false`; run weekday EIBOR sync (`scheduled-jobs.yml`) and 00:00 GST Excel backups (`daily-backup.yml`) exclusively from GitHub Actions.
- Configure `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (or `R2_*`) for private `client-vault` and `daily-backups` buckets. Never upload backup workbooks as unencrypted GitHub Actions artifacts.
- Set `PG_CA_CERT` when connecting to PostgreSQL instances requiring a private CA certificate (`rejectUnauthorized: true`).
- Configure Android release signing secrets (`ANDROID_KEYSTORE_*`, `INSIDE_ANDROID_KEYSTORE_*`) on the `main` branch only.

---

## Reporting a Vulnerability

Report suspected vulnerabilities privately to the **Office Administrator** (`admin@betterwaymortgages.ae`) or **Co-Owners**. Never open a public GitHub issue for security findings, and rotate any exposed credentials immediately across both Betterway OS and `betterwaymortgages.ae`.
