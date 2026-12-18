# Website Integration (`betterwaymortgages.ae` ↔ Betterway OS v5)

The public website (`https://betterwaymortgages.ae`) never embeds internal OS screens or calls OS routes directly from visitor browsers. Its server-side Worker relays signed requests to Betterway OS v5 (`https://os.betterwaymortgages.ae`) and forwards strictly scoped client or partner portal session cookies.

---

## 1. Relayed Website & Portal Endpoints

| OS Route (`src/server/routes/`) | Purpose | Verification & Rate Controls |
|---|---|---|
| `POST /api/v1/intake/leads` (`website-compat.ts`) | Website contact, rate request, callback, and chat leads | Timing-safe `x-betterway-signature` HMAC + `app_rate_limits` per verified visitor IP |
| `POST /api/v1/intake/applications` (`website-compat.ts`) | Online mortgage application: opens lead + Case Login (`02_ELIGIBILITY`), logs 3 consents, provisions Client Portal credentials | HMAC signature + `5` requests / 15 min per verified visitor IP |
| `GET /api/v1/public/rates`, `/cms`, `/vcard/:slug` (`website-compat.ts`) | Public bank rate matrix, published CMS offers/banners, advisor vCard exports | Edge-cacheable read-only JSON / `.vcf` feeds (`Cache-Control: public`) |
| `GET /api/v1/portal/me`, `POST /api/v1/portal/auth`, `/notes` (`client-portal.ts`) | Isolated Client Portal: single Case Login stage, bank applications, checklist & messages | `bw_client_portal_session` HMAC cookie + DB-backed lockout |
| `POST /api/v1/portal/documents/file` (`client-portal.ts`) | Client KYC / income document upload (up to 10 MB) | Portal session + extension, MIME & magic-byte validation (`validateClientPortalFile`) into private `client-vault` bucket |
| `POST /api/v1/partner-portal/register` (`partner-portal.ts`) | Partner registration (queued for Management / Co-Owner approval). `partnerType: 'agent'` needs an agency name and a RERA BRN or licence reference (ORN optional); `partnerType: 'affiliate'` (introducer without a RERA card) needs `introducerSource` and `affiliateDeclaration: true`, and stores no RERA reference. Payouts still go only to verified corporate accounts | HMAC signature |
| `POST /api/v1/partner-portal/auth`, `GET /me`, `POST /referrals` (`partner-portal.ts`) | Partner Portal dashboard and referral submission | `bw_partner_session` HMAC cookie (12h TTL) |

---

## 2. Signatures, Visitor IP Relay & Cookie Isolation

- **HMAC Body Verification (`src/server/lib/website-security.ts`):** Every intake webhook checks `x-betterway-signature: sha256=<hex>` computed with `BW_INTAKE_HMAC_SECRET`. When `x-betterway-timestamp` is supplied (or `BW_REQUIRE_SIGNATURE_TIMESTAMP=true`), replay timestamps older than 5 minutes are rejected. In `NODE_ENV=production`, missing secrets fail closed with `503 INTAKE_UNCONFIGURED`.
- **Signed Visitor IP Relay:** Visitor IPs arrive via `x-betterway-client-ip`, `x-betterway-relay-ts` (5-minute window), and `x-betterway-relay-sig` (HMAC of `${ip}|${ts}`). Unverified headers are ignored.
- **Portal Cookie Scoping:**
  - Client portal sessions use `bw_client_portal_session` signed with `BW_CLIENT_PORTAL_SECRET` (or `BW_SESSION_SECRET`). `sanitizeCaseLoginForClient` strips staff notes, internal rates, and storage object keys.
  - Partner sessions use `bw_partner_session` signed with `BW_PARTNER_PORTAL_SECRET` (or `BW_SESSION_SECRET`). Partners view only referral first name, pipeline stage, and payout status.
- **Role Governance:** Website CMS offer publishing (`/api/website/offers/:id/publish`) and partner approvals/payouts enforce **Co-Owner** / **Management** RBAC checks server-side (`src/server/routes/website.ts`, `src/server/routes/partner-portal.ts`).

---

## 3. Required Configuration

| Variable | Description |
|---|---|
| `BW_INTAKE_HMAC_SECRET` | Shared 32+ byte secret matching the website Worker (`openssl rand -hex 32`) |
| `BW_SESSION_SECRET` | Signing secret for Client and Partner portal HMAC cookies (`bw_client_portal_session`, `bw_partner_session`); staff `bw_sid` sessions use 256-bit opaque DB-backed tokens keyed with `APP_SECRET` (`pv` fingerprint) |
| `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET` | Optional dedicated secrets for client and partner portal cookies |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (or `R2_*`) | Required for private `client-vault` document storage |
| `BW_WEBSITE_URL` / `WEBSITE_URL` | `https://betterwaymortgages.ae` |
| `CORS_ALLOWED_ORIGINS` | `https://os.betterwaymortgages.ae,https://betterwaymortgages.ae` |

Automated verification suite: `npx tsx tests/website-compat.ts`.
