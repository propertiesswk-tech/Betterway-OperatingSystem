# Security Policy — Betterway OS v5

## Governance Hierarchy (Co-Owner Equality & Role Isolation)
- **Co-Owners (`OWNER`, two equal accounts):** Hold top-level governance over executive ledgers, Privacy Fast Track (`private_to_owner_id` lane isolation), and Master Log approvals. Destructive Delete Bin purges and payout releases require **2-of-2 approval by both distinct Co-Owner accounts** (`src/server/engine.ts`).
- **Office Administrator (`OFFICE_ADMIN`):** Day-to-day brokerage administration. Master Log changes and public website publishes stage for Co-Owner approval.
- **Management & Advisory Roles:** `TEAM_MANAGER`, `OPERATIONS_MANAGER`, `HR_MANAGER`, `IT_MARKETING`, and `ADVISOR` are enforced on the server (`src/shared/rbac-matrix.ts`, `src/server/lib/rbac-enforce.ts`, `src/server/engine.ts`) before any route runs (`src/server/app.ts`). Everything except sign-in, the health check, signed webhooks and the public pages needs a signed-in account.
- **Fixed Access:** What each department and role can open is fixed in the code and cannot be changed from a screen. Only Owners create staff accounts, change roles or set a new password for someone.
- **Delete Requests:** Operations can see deleted records that wait; only the two Owners together can restore or remove them.
- **Creator Scoping:** Advisors access only their own leads, cases, and Case Logins unless explicitly shared or reassigned by Management or Co-Owners. HR and IT/Marketing accounts have zero pipeline or Client Vault visibility.

---

## Cryptographic, Transport & Application Controls

1. **Password Storage & Complexity:** Per-user salted `scrypt` hashes verified via `crypto.timingSafeEqual` (`src/server/auth.ts`) with constant-time dummy verification for unknown accounts and a 256-character password length guard.
2. **Brute-Force Lockout & Rate Limiting:** Failed sign-ins and sensitive endpoints are counted in the database (`app_rate_limits` in `src/server/lib/pg-pubsub.ts`), so the limits hold when several copies of the server run. A temporary password opens nothing except the screen that replaces it.
3. **Opaque DB-Backed Session Cookies & Revocation (`bw_sid`):** Staff login issues a 256-bit (`32`-byte `base64url`) opaque session token stored as its SHA-256 hash in the `sessions` table with expiry (`expires_at`) and a keyed password-hash fingerprint (`pv` derived via `APP_SECRET`). Password changes and `revokeOtherSessions()` immediately end every earlier session. Web sign-in returns the session only as a cookie that page scripts cannot read. Mutating cookie-authenticated requests enforce `X-BW-Client` header verification (`web` / `mobile` / `native`), while `BW_SESSION_SECRET` signs isolated Client and Partner portal HMAC cookies (`bw_client_portal_session` and `bw_partner_session`).
4. **Cloudflare Origin Lock (`X-Betterway-Edge-Secret`):** The live server accepts requests only through Cloudflare. The Worker `betterway-os-edge` adds the header, and the `onRequest` hook (`src/server/app.ts`) answers `403` to any request without the right value, except `/api/health`. The comparison takes the same time for right and wrong values.
5. **Transport & Browser Hardening:** `@fastify/helmet` enforces strict Content-Security-Policy (`frame-ancestors 'self'`, `object-src 'none'`), HSTS in production, `X-Content-Type-Options: nosniff`, prototype-pollution key stripping (`__proto__`, `constructor`, `prototype`), and SSRF blocking (`src/server/lib/net-guard.ts`). Fonts, scripts and the picture-to-text reader come from our own server, so pages load nothing from outside services.
6. **UAE PDPL Privacy & PII Shield:** Client mobile numbers are masked server-side by role (`MASK`), with audited unmask logging. Outbound LLM prompts pass through `scrubPiiForLlm()` (`src/server/lib/pii-shield.ts`) to strip Emirates IDs, IBANs, emails, phone numbers, card numbers, and passport identifiers, and through `hideClientNames()` (`src/server/lib/client-names.ts`) to hide the names of clients on file. Marketing consent is stored only when the person gave it. Field-visit GPS points are deleted after `gps_retention_days` (90). Pictures and PDFs are read for text on our own server or in the browser, never by an outside service.
7. **Webhook & Cron Fail-Closed Authentication:** Website intake (`/api/v1/intake/*`), Hikvision attendance (`/api/v1/attendance/hikvision`), inbound bank mail (`/api/v1/case-logins/bank-mail-webhook`), and mobile release webhooks verify timing-safe SHA-256 HMAC signatures (plus optional 5-minute timestamp replay protection). Scheduled EIBOR sync (`/api/v1/rates/cron-sync`) requires a verified `CRON_SECRET` Bearer token.
8. **Client & Partner Portal Isolation:** Clients see strictly their own Case Login (`sanitizeCaseLoginForClient`), and uploads undergo strict extension, MIME, size (10 MB), and magic-byte validation (`validateClientPortalFile`) into private `client-vault` object storage (`Supabase Storage` or `Cloudflare R2`) with path-traversal rejection. Partner agents view only referral first names, stages, and payout statuses.
9. **Staff File Access (`/api/files/:id`, `/api/v1/files`):** A stored file opens only for people who can open the record it belongs to (`canOpenAttachment` in `src/server/routes/files.ts`, `resolveRecord` in `src/server/routes/record-files.ts`): the same module, advisor row, client scope and HR rules as the record itself. The person who added a file and the Owners can always open it. Chat files open for members of a chat where they were shared, and only a file's uploader (or an Owner) can share it into a chat by id. Anyone else gets "not found". Web pages, SVG, scripts and installers are refused at upload, and any such file already stored is served as a download, never inline. Removing a file needs its uploader, an Owner, or delete permission on its record.
10. **Mobile Privacy (`FLAG_SECURE`):** Both apps talk only to `https://os.betterwaymortgages.ae`. Betterway Inside (`com.betterwaymortgages.inside`) enforces reference-counted Android `WindowManager.LayoutParams.FLAG_SECURE` via Kotlin `BwLiveModule` across all Client Vault and lead assignment screens, and clears native flags/tokens upon sign-out.
11. **Append-Only Audit Trail:** `audit_log` enforces database `BEFORE UPDATE` and `BEFORE DELETE` immutability triggers (`src/server/schema.ts`) on both SQLite and PostgreSQL.
12. **Encrypted Integration Secrets:** Stored connector secrets are encrypted at rest via AES-256-GCM using `APP_SECRET` (`src/server/settings.ts`). Set `REQUIRE_APP_SECRET=true` wherever the server's disk is not kept (Cloud Run, ECS).
13. **System Details Stay Inside (`src/server/lib/friendly-errors.ts`, `seesSystemDetails`):** Staff, clients and strangers get plain messages without file names, database text, supplier names or code addresses. `/api/health` tells strangers only whether the system works. Versions, provider names and technical errors are shown to the Owners and the IT role only.
14. **App Downloads From Our Own Address (`src/server/lib/app-files.ts`, `src/server/routes/app-download.ts`):** Phones and browsers get both Android apps from `os.betterwaymortgages.ae`. The code repository never appears in a link, page or answer, so it can be private. New app files are accepted only with a signature over the version, build, file checksum and time.
15. **Small App Updates (`src/server/lib/app-updates.ts`, `src/server/routes/app-updates.ts`):** Only the build can send them: each request is signed over its content, the app and the time, and is refused after ten minutes. The server checks every file against its SHA-256 value, and the app checks it again. Updates come over HTTPS from `os.betterwaymortgages.ae`; the code in them has no signature of its own, so the secret that sends them must stay secret.
16. **Demo Account (`src/server/demo/account.ts`):** Off until an Owner switches it on. It is a separate database in the server's memory with invented people. A demo sign-in opens only that database, a real sign-in never does, and nothing leaves it: outside requests, e-mail, notifications, AI and cloud storage are refused inside it. A new password, or switching it off, ends every demo sign-in.
17. **Check-in and Visits (`src/server/domain/check-in.ts`, `field-visits.ts`, `office-place.ts`):** The server decides; the apps only send.
    - **Person:** a live photo with a hand sign that the server chooses, valid for five minutes and once. A photo that was used before is refused; one that looks the same is marked.
    - **Phone:** each person has one accepted phone. Its key is in the app's secure storage or in a cookie that page scripts cannot read. A colleague's phone is refused, a new phone waits for approval.
    - **Place:** a location that Android calls invented is refused and the managers are told. Impossible travel, a location repeated to the last digit and a very rough one make the check-in wait.
    - **Office:** proven by the changing reception code (once for each person), or by the internet address of the office. That address is read from Cloudflare's own header or the last proxy hop, never from what the phone claims, and is saved only from inside the office.
    - **Decision:** what is not certain is *Waiting for approval* and does not count for attendance or salary. Nobody decides about themselves. Attendance, check-ins and visits cannot be written through the general record pages. Every decision is in the audit trail.
    - **Limits:** no check on a phone is beyond a skilled attacker. A browser cannot say whether a location is invented, and a changed phone can lie. This is why a person compares the photo, and why such check-ins wait.
    - **Tests:** `tests/secure-check-in.ts` tries each of these tricks.

---

## Privacy and UAE Rules

- **What people are told:** `/privacy` (what is kept, why and for how long), `/terms` and `/legal`, linked from the sign-in page and both phone apps. When a retention time or a supplier changes, change `public/privacy.html` in the same commit.
- **Calling rules:** `src/shared/calling-rules.ts` holds the UAE telemarketing hours and limits that *Cold Calling* and *Calling Lists* follow.
- **Consent:** a person's marketing consent is *Unknown* until they give or refuse it.
- **Tests:** `tests/security-and-privacy.ts` and `tests/uae-compliance-rules.ts` fail when one of these rules is broken.

---

## Production Deployment Checklist

- Create a separate random value of 32 bytes or more (`openssl rand -hex 32`) for each of `APP_SECRET`, `BW_SESSION_SECRET`, `BW_CLOUDFLARE_EDGE_SECRET`, `CRON_SECRET`, `BW_INTAKE_HMAC_SECRET`, `BW_CMS_REVALIDATE_SECRET`, `BW_HIKVISION_HMAC_SECRET`, and `BW_BANK_MAIL_WEBHOOK_SECRET`.
- Set `NODE_ENV=production`, `STARTER_DATA=false`, `TRUST_PROXY=true`, `BEHIND_CLOUDFLARE=true`, and `COOKIE_SECURE=true`.
- On hosts whose disk is not kept (Cloud Run, ECS), set `REQUIRE_DATABASE_URL=true` and `REQUIRE_APP_SECRET=true`, and connect private file storage: `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or `R2_*`.
- Leave `DEMO_ENABLED=false`. If the demo account is needed, an Owner switches it on under *Staff Accounts* with a password that is used nowhere else, and off again afterwards.
- Set `BW_APP_UPDATE_SECRET` to a value of its own on the server and in the GitHub secrets. Small app updates run on every phone, and the website also knows the release secret that is used without it.
- Keep the origin-lock value in a Cloudflare secret, not in the Worker's code.
- Have one working backup outside the server. Never upload backup workbooks as GitHub Actions artifacts.
- Set `PG_CA_CERT` when the PostgreSQL host uses a private CA certificate.
- Keep the code repository private. Before that, set `BW_GITHUB_TOKEN` on the server and check both app download links.
- Keep the Android signing secrets (`ANDROID_KEYSTORE_*`, `INSIDE_ANDROID_KEYSTORE_*`) for builds from `main` only.

---

## Reporting a Vulnerability

Report suspected vulnerabilities privately to the **Office Administrator** (`admin@betterwaymortgages.ae`) or **Co-Owners**. Never open a public GitHub issue for security findings, and rotate any exposed credentials immediately across both Betterway OS and `betterwaymortgages.ae`.
