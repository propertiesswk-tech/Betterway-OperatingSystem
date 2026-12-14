# History

The newest change comes first. Add a line here in the same pull request as any change that alters behaviour, a route,
a variable or a deployment step.

## December 2026

- **Audit fixes, one Android app, plainer menus.** Security and data-loss fixes; light app chrome and phone fit rules;
  Inside screens (client WhatsApp, office phone, leads) moved into the single Android app and `inside-mobile/` removed;
  iPhone uses the Safari home-screen app with web push; push alerts for owner approvals, new enquiries, field reports,
  task escalations and SOS; leads de-duplicated across channels and the Lead Vault; stage moves one step at a time
  (Owner can skip); no invented price or income on new enquiries; 15% non-resident haircut by default; WPS needs
  `BW_MOHRE_EMPLOYER_ID`; VAT 201 by quarter and credit notes (migration 015); yearly leave reset and balance check;
  QR sign-in needs a 4-digit code; plainer menu labels. New variables: `BW_MOHRE_EMPLOYER_ID`,
  `BW_REQUIRE_SIGNATURE_TIMESTAMP`.
- **OS declutter.** The top bar keeps search, Inside, alerts, Quick Add and the account menu (clock, screen time, guide switch, theme, customise and edit moved into the account menu or off the bar); page headers lose the eyebrow line and logo tile; the page-guide strip shows only while the Visual Guide is on; Home drops the Inside widget, the KPI tiles and the Guide button.
- **Native Inside app (`inside-mobile/`), day log in Inside web, roomier OS spacing.** The new Expo app has chats with files and voice notes, WhatsApp, phone, leads, day log and in-app LiveKit calls; Inside web gets a "My day" view; OS pages get wider padding and gaps.
- **Inside moved out of the OS; day log; masked-lead assignment; Mortgage Academy library.** The OS menu now has one
  "Open Betterway Inside" entry that leads to `/inside` (chat, WhatsApp and Cloud PBX calling); the old in-OS softphone
  dock and `/os/inside`, `/os/sip-calls` pages redirect. Cloud PBX balance is no longer stored or shown. Managers can
  assign vault leads masked or unmasked per recipient (`unmaskedUserIds`). New daily activity log
  (`/api/v1/day-log`, `/os/pipeline?tab=daylog`, mobile "My day"). The Academy is now "Mortgage Academy" with
  Decks & Books and Client Languages tabs; content lives in `src/lib/academy/mortgage-academy-library.json` and
  `python3 scripts/build-academy-library.py` rebuilds the PPTX/PDF files in `public/academy/library/`.
- **Full-repository security, CBUAE math, concurrency, mobile & infra hardening (migrations `012`–`014`).** Fixed
  critical and high-priority flaws across authentication, Vault Shield, private group isolation, HR access controls,
  Case Logins, financial math, Cloud PBX, mobile apps, Android APK, CI workflows, and frontend UX:
  - *Vault, Auth & Access Control:* fixed legacy `vault_leads` query/pagination, fail-closed Vault Shield caching, and
    owner revocation logic; enforced `grp:*` custom-group isolation across chat, notifications, attachments, and calls;
    enforced strict per-section HR field allowlists and peer PII redaction; restricted `GET /api/v1/hr/role-access` to
    privileged roles; enforced mandatory session password-hash fingerprint (`pv`) verification; made Co-Borrower optional
    on Case Logins with 1:1 parity when added; hardened client portal uploads, rate limits, redaction, `download`
    disposition, strict extension allowlists, and orphan file cleanup; renamed duplicate `004_duty_shift_hours.sql` to
    `012_duty_shift_hours.sql`, added `013_audit_hardening_rls_and_indexes.sql`, and added
    `014_audit_truncate_guard_and_indexes.sql` (`BEFORE TRUNCATE` audit guard, optional `co_borrower`, migration `010`
    RLS, `ON DELETE SET NULL` foreign keys, hot indexes, and storage MIME allowlists).
  - *Finance, CBUAE & Shared Concurrency:* stopped recursive +5% VAT compounding on expense edits; locked Paid FTA
    invoices against downgrade/deletion; guarded EIBOR/rate parsing against `null`/empty `0%` coercion and added live
    tenor merging; fixed CBUAE DBR remediation, AED 5M LTV cap, Off-Plan LTV, RAK 2% transfer fee, cheque ledger totals,
    and co-borrower low-doc rules; hardened WPS `.SIF` field sanitization, RFC-4180 + comma-price CSV parsing, UTC/Dubai
    UAE business-day math, and `usesSharedDatabase()` checks across API routes; added `withSharedLock` around shared
    `app_settings` read-modify-write paths.
  - *Comms, Mobile, Android, Frontend & CI:* eliminated infinite `/inside` read-receipt and LiveKit call-poll loops;
    added HTTP `Range` (`206`) audio streaming, RFC-1738 `~` encoding, fail-loud `daily-backup.yml` checks, and removed
    plaintext PII backup artifact uploads from GitHub Actions; fixed mobile `useApi` stability, native CallKit/Telecom
    handoff, inline voice-note streaming, field-duty waypoints, `/inside` and `?group=` deep links, custom-group call
    routing, and chat-only realtime reloads; hardened Android `MainActivity` and fail-closed APK signing,
    `rel="noopener noreferrer"` links, sandboxed preview iframes, opaque `<select>` menus, and dark-mode customizer CSS
    scoping.
- **Cloud PBX browser softphone upgraded to v9 (`/inside`).** Upgraded the embedded WebRTC softphone loader to v9
  (`loader-phone-lib.js?sub_v=3` and `loader-phone-fn.js?sub_v=2`), fixed the position argument to pass a structured
  `{ right, bottom }` object instead of a string, added readiness waiting for dynamically appended WebRTC child
  scripts, auto-mounted the softphone on `/inside` load when Cloud PBX credentials and PBX ID are configured, and
  updated CSP `script-src` so WebRTC JSONP calls succeed without browser blocks.
- **Sales Academy & Video Class (`/os/academy`).** Upgraded the internal academy with 6 HD 720p training videos and
  lesson assessments (`public/academy/videos/`), a 12-scenario A.C.E. objection simulator, 5 interactive CBUAE deal
  labs, an all-staff shared-commission earnings lab, a curated directory of 18 free external certified courses with
  role-based 30-60-90 certification roadmaps, and a 12-question Capstone Exam issuing printable completion credentials.
  Existing academy encyclopedia, jargon, formula, role-checklist, and corporate workbook tabs remain intact.
- **Rates sync no longer fails silently.** The weekday rates job (`scheduled-jobs.yml`) used to skip the sync and still
  show success when the `CRON_SECRET` repository secret was missing. It now fails with a message saying to add it.
- **Forgot password.** The staff sign-in page has a "Forgot password?" link (`/forgot-password`,
  `POST /api/v1/auth/forgot-password`). The Owners, HR Manager and Office Admin who may reset that person get an in-app
  and push alert (Owners only for an Owner), and the request waits under My password (`/os/account`). From there an
  admin emails a single-use reset link valid for 24 hours (`/reset-password`, `/api/v1/auth/reset-password`); it is
  sent through Resend when `RESEND_API_KEY` is set, otherwise the admin opens it pre-written in their own mail app.
  A newer link or any password change retires the old link. The form answers the same for unknown emails.
- **Client portal reference numbers are harder to guess.** New references end in six random letters and digits
  (`BW-LGN-2026-K7M4QX`, `BW-REF-2026-…`; no O, I, L, 0 or 1) instead of four digits, so a reference can no longer be
  found by trying numbers. Existing four-digit references keep working. The client portal also blocks an address after
  15 failed sign-ins in 15 minutes across all references, and new client passwords must not be common, repeated
  characters or contain the reference number.
- **App update popup.** The phone app now reports its build number (`X-BW-App-Build`) and the server keeps each
  person's build (`app_build:<user>`). When the build workflow publishes a newer build, staff whose phone is behind
  get a popup on the dashboard that comes back every hour until they install it (`GET /api/v1/mobile/update-status`),
  and the app's home screen shows an alert and a banner with the download link. Phone build is now 44.

- **Same data everywhere, live.** Saves now reach every open screen within about a second: the server sends a
  "data changed" ping (area names only, no record contents) on a staff-wide Supabase Realtime topic after any write,
  and the web OS (pipeline, CRM, case logins, cold calling, office records, dashboard and other shared screens) and
  every phone screen refetch. Phones also refetch when brought back to the foreground.
- **Live pings fixed.** The server posted to a Realtime address that does not exist
  (`/realtime/v1/api/broadcast/<topic>/events/<event>`) and ignored the error, so instant chat, typing, read-receipt
  and incoming-call pings never arrived and the apps fell back to polling. It now uses Supabase's broadcast endpoint
  (`POST /realtime/v1/api/broadcast`).
- **No lost saves with more than one server.** Case logins, leads, cold calls, staff records, partners, chat read
  markers and phone tokens were protected by an in-memory lock only, so two servers (Amplify runs several) could
  overwrite each other's changes. A shared lock row in `app_settings` (`lock:<record>`) now serialises them across
  servers; a lock left by a crashed server expires after 15 seconds.
- **Lists past 1000 records.** Supabase returns at most 1000 rows per request, so case logins, leads, cold calls and
  other lists silently stopped at 1000 (and duplicate reference numbers became possible). Lists are now read in pages.
  Website form duplicate checks look the event up directly.
- **No silent stand-in data on the live server.** If the database could not be reached, case logins and the staff
  list quietly showed a local temporary file instead (empty or sample data). The live server now reports the error,
  and refuses to start keeping records in a local file when Supabase settings are missing.
- **Password changes sign out other devices.** Sessions carry a keyed fingerprint of the password they were opened
  with; changing or resetting a password ends every other session. Sessions now slide: `/auth/me` hands out a fresh
  token once the current one is 6 hours old, so the phone app and an open browser tab are not signed out mid-shift.
  A network error on the web no longer looks like a sign-out.
- **Login lockout across servers.** The 5-failures lockout for staff, client portal and partner sign-in is shared
  through the database (hashed login names), not per server.
- **Phone that changes hands.** Signing out now detaches the phone's notification and call-ring tokens before the
  session ends (before, the request went out unsigned and failed, so the phone kept getting the previous person's
  alerts), and registering a phone removes its token from anyone else. Android `versionCode` / iOS build 43.
- **Tests and CI.** `npm run test:ci` now runs every offline test (41 files) and only skips the database suites; the
  database suite runs only against a separate test project (`BW_TEST_SUPABASE_*` secrets) and refuses the live one.
  The phone app's tests are no longer picked up by the web test runner.
- **AWS deploy workflow removed.** `deploy-aws.yml` never ran (no AWS keys in GitHub); AWS Amplify deploys `main` to `os.betterwaymortgages.ae`. The ECS stack stays as an optional, manual path. The Vercel project is deleted.
- **Vercel removed; Cloudflare + AWS only.** `vercel.json` (its crons already run from GitHub Actions) and the `VERCEL` client-IP branch are gone, so `x-vercel-forwarded-for` is never trusted. Docs and comments now point at AWS. `os.betterwaymortgages.ae` is the only OS address.
- **Android app uses only os.betterwaymortgages.ae.** The server switch on the sign-in screen is gone, and `os.betterwaymortgages.com` and the old Vercel addresses are no longer trusted by the app. A saved server other than `.ae` is dropped on the next start.
- **App download card on the OS home.** A "Get the Betterway app" card under Start Here links to the Google Play
  listing (`com.betterwaymortgages.os`), with the latest signed APK from the `mobile-latest` release as a backup.
- **Phone app no longer trusts the old Vercel addresses.** `betterwayos.vercel.app` and
  `betterway-mortgages-os.vercel.app` are outside the company's Vercel project and still run an old build, so the app
  never sends a token or password there and offers no "Vercel backup" server. The Hikvision relay now posts to
  `os.betterwaymortgages.ae` by default.
- **Demo account is off in production.** The demo account signs in with the Owner role, so on the live server
  `/api/v1/auth/demo-account` now returns 403, the normal login refuses the demo email, existing demo sessions are
  rejected, and the demo buttons are hidden on the web login page and in release phone builds. It still works in
  development.
- **Same bank, different loan type.** A proposal can compare, for example, RAKBANK · STL with RAKBANK · NSTL; only
  an exact repeat of bank and loan type is flagged.
- **Letterhead lines can be hidden one by one.** The document preview has switches for the office address, the
  email and website, and the licence statement. The choice is remembered in the browser and also applies to the
  invoice, commission and warning-letter sheets, legal forms, HR print-outs and the proposal Excel.
- **Housekeeping.** ESLint is set up (`npm run lint`, run in CI); migration `011` records the `service_role`
  grants new Supabase projects need and pins two function search paths; main builds the phone app once per merge.
- **Bank and loan type in one dropdown.** In the proposal, each bank lists its loan types (for example
  ENBD · STL and ENBD · NSTL), so one pick switches the same bank between them and loads that type's rates.
- **Phone app builds Android only.** The mobile workflow skips iOS until the repository variable `BW_BUILD_IOS`
  is set to `true`.
- **Staff can change their own password.** New page **Settings → My password** (`/os/account`) for every role.
  Owners, the HR Manager and Office Admin can also give a staff member a new temporary password there; only an
  Owner can reset an Owner. Every change and reset is written to the audit log.
- **Runs on AWS Amplify.** `package.json` no longer sets `"type": "module"`, so the built `server.js` loads under
  Amplify's Next.js adapter (it crashed at start-up before). Production deploys from `main` to the Amplify app
  `betterwayos` in `eu-north-1`.
- **OS address is now `os.betterwaymortgages.ae`.** Template defaults, Dockerfile, workflows, the mobile app's default
  server and every website, LiveKit and SIP hostname moved to `.ae`. Email addresses and the Google Workspace domain
  stay on `.com`; the mobile app still trusts `os.betterwaymortgages.com` for older installs.
- **Documents brought up to date.** README, security policy, deployment guide, baseline record, mobile and door-relay
  documents describe the OS as it runs now. Superseded planning documents and competitor reports were removed. A test
  keeps staff names, personal paths and account handles out of documents.
- **Hosting moved to AWS ECS Fargate** (pull requests 31 and 33): one CloudFormation stack in `me-central-1`, an ALB
  that accepts Cloudflare only, zero-downtime rolling deploys from `main`, and scheduled jobs in GitHub Actions.
  App Runner and the edge proxy Worker were retired.
- **iOS build fix** (pull request 30): the iOS link error is fixed and CI fails on `xcodebuild` errors.
- **Website applications, client documents and partner agents** (pull request 29). The website's online application
  opens a lead and a case login, records consents and signs the client into the portal. Clients upload documents to
  the private `client-vault` bucket; staff open them through signed links. Partner agents apply on the website, are
  approved under **Partner agents**, and see their referrals' stages and commission status. Requests from the website
  are signed with `BW_INTAKE_HMAC_SECRET`, including the visitor's IP. See [WEBSITE_INTEGRATION.md](WEBSITE_INTEGRATION.md).

## November 2026

- **Version 3 rebuild.** Next.js 15 and Supabase with migrations `001` to `010`: pipeline and CRM, client vault with
  masked numbers, executive fast track and 2-of-2 owner approvals, finance, compliance, HR, attendance and GPS, website
  CMS, owner workspace, mortgage operations, security hardening, attachments, case logins with co-borrowers and the
  client portal.
- **First AWS hosting plan.** Standalone Docker image and Cloudflare in front, later replaced by ECS Fargate (see
  [AWS_CLOUDFLARE_DEPLOYMENT.md](AWS_CLOUDFLARE_DEPLOYMENT.md)).
- **Native mobile app.** React Native and Expo app for Android and iOS on the same API, with biometric owner approvals,
  office check-in, calls and utilities. See [../mobile/README.md](../mobile/README.md).
- **Locked brand and formulas.** Logo, palette, lifecycle terms and CBUAE formulas recorded in
  [BETTERWAY_OS_LOCKED_BASELINE_RECORD.md](BETTERWAY_OS_LOCKED_BASELINE_RECORD.md) and `src/lib/domain/brand-baseline.ts`.
