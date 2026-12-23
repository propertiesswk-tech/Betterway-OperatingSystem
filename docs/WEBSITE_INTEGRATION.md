# Website Integration (`betterwaymortgages.ae` ↔ Betterway OS v5)

The public website (`https://betterwaymortgages.ae`) never embeds internal OS screens or calls OS routes from visitors' browsers. Its server passes signed forms and live chat to Betterway OS (`https://os.betterwaymortgages.ae`).

**Apply, Sign in, the client portal and the partner portal are in the Betterway Hub** (`https://hub.betterwaymortgages.ae`). The website's *Apply* and *Sign in* buttons and its older sign-in addresses open the Hub; `/apply` and `/partners/register` explain the steps and lead there. The Hub is served by the OS itself, so there is one form, one sign-in and one record.

| What a person does | Where it arrives in the OS |
|---|---|
| Fills in a website form or a callback request | *Enquiries*, and a lead with its BW-REF number |
| Writes in the live chat on the website | *Enquiries* at once; the answer appears in the same chat window within seconds |
| Asks a question in the Hub | *Enquiries*, and a lead |
| Applies for a mortgage in the Hub | *Enquiries*, a lead and a case in *Mortgage Applications*; the client is signed in to their portal |
| Writes in the client portal, or uploads papers | *Enquiries* and the case |
| Partner writes a message or sends a client | *Enquiries*, and a lead for the client sent |
| Someone asks to become a partner | *Enquiries* and *Partner Agents* |

Everyone who answers enquiries (Marketing & IT, managers, Office Admin, Owners) is alerted at once with a pop-up in the middle of the screen and on the phone, and again after one hour without an answer (`ENQUIRY_REMINDER_MINUTES` in `src/shared/enquiries.ts`).

---

Marketing consent is recorded only when the person gave it on the form; without an answer it stays *Unknown*. The privacy policy and terms that website forms should link to are `https://os.betterwaymortgages.ae/privacy` and `/terms`.

---

## 1. Relayed Website & Portal Endpoints

| OS Route (`src/server/routes/`) | Purpose | Verification & Rate Controls |
|---|---|---|
| `POST /api/v1/intake/leads` (`website-compat.ts`) | Website contact, rate request, callback, and chat leads | Timing-safe `x-betterway-signature` HMAC + `30` requests / 15 min per verified visitor IP |
| `POST /api/v1/intake/applications` (`website-compat.ts`) | Online mortgage application: opens lead + Mortgage Application (`02_ELIGIBILITY`), logs 3 consents, provisions Client Portal credentials | HMAC signature + `5` requests / 15 min per verified visitor IP |
| `POST /api/v1/live-chat/messages`, `/poll` (`enquiry-desk.ts`) | Website live chat, passed on by the website's server: a visitor's message, and the team's answers since the last one seen. A visitor who leaves a phone number becomes a lead | HMAC signature + `60` messages / 10 min per visitor IP and `40` per chat; `240` looks for answers / 10 min per chat |
| `POST /api/v1/portal/apply`, `/ask` (`client-portal.ts`) | Mortgage application and question from the Hub | Browser `Origin` must be the Hub or the OS, `5` applications and `10` questions per 15 min and IP, hidden field against robots |
| `GET /api/v1/public/rates`, `/cms`, `/card/:slug`, `/vcard/:slug` (`website-compat.ts`) | Public bank rate matrix, published CMS offers/banners, digital business cards (shown at `/card/:slug`) and their contact files | Edge-cacheable read-only JSON / `.vcf` feeds (`Cache-Control: public`) |
| `GET /api/v1/portal/me`, `POST /api/v1/portal/auth`, `/notes`, `/logout` (`client-portal.ts`) | Isolated Client Portal: single Mortgage Application stage, bank applications, checklist & messages | `bw_client_portal_session` HMAC cookie + lockout after `5` wrong tries / 15 min; notes `25` / 15 min |
| `POST /api/v1/portal/documents/file` (`client-portal.ts`) | Client KYC / income document upload (up to 10 MB) | Portal session, `40` uploads / 15 min + extension, MIME & magic-byte validation (`validateClientPortalFile`) into private `client-vault` bucket |
| `POST /api/v1/partner-portal/register` (`partner-portal.ts`) | Partner registration (queued for Management / Co-Owner approval). `partnerType: 'agent'` needs an agency name and a RERA BRN or licence reference (ORN optional); `partnerType: 'affiliate'` (introducer without a RERA card) needs `introducerSource` and `affiliateDeclaration: true`, and stores no RERA reference. Payouts still go only to verified corporate accounts | HMAC signature + `10` requests / 15 min |
| `POST /api/v1/partner-portal/auth`, `GET /me`, `POST /referrals` (`partner-portal.ts`) | Partner Portal dashboard and referral submission. `/auth` and `/me` also return the partner's plan, payout terms, enabled features, Betterway contact and client link. `register` accepts an optional `invitedBy` partner code (refer-and-earn); unknown codes are ignored | `bw_partner_session` HMAC cookie (12h TTL) |
| `GET /api/v1/partner-portal/dashboard?period=ytd\|12m\|all`, `/clients`, `/payouts`, `/updates`, `/resources?kind=documents\|tutorials`, `/refer-earn` (`partner-portal.ts`) | Partner Portal sections: revenue (paid, processing, expected, loan volume), case distribution, monthly activity, conversion, client list with stage tracker, payout clock and payment readiness, bank updates, documents centre, tutorials, invite links | `bw_partner_session` cookie; each section returns `403` when it is switched off for the partner's plan |
| `POST /api/v1/partner-portal/clients/:ref/update-request` (`partner-portal.ts`) | Partner asks for a case update; notifies the case adviser and the partner's Betterway contact | `bw_partner_session` cookie + `20` requests / hour |
| `POST /api/v1/partner-portal/apply` (`partner-portal.ts`) | Partner application sent straight from the Partner Hub sign-in page (same fields as `register`) | Browser `Origin` must be `https://hub.` or `https://os.betterwaymortgages.ae` / `.com` (localhost only outside production), `5` requests / hour per IP, honeypot field `website` |
| `GET`/`POST /api/v1/partner-portal/messages`, `GET /pulse` (`partner-portal.ts`) | Messages between a partner and the team, and a light check for anything new, so the Hub updates by itself | `bw_partner_session` cookie |
| `GET /api/v1/partner-portal/designs`, `/designs/:design` (`partner-portal.ts`) | The partner's own card and posts with the Betterway logo | `bw_partner_session` cookie |
| `GET /api/v1/partner-portal/news` (`partner-portal.ts`, `src/server/lib/dubai-news.ts`) | Live Dubai property and mortgage headlines for the Hub sign-in page, from Google News RSS, filtered for relevance, cached 30 minutes; keeps the last good list when the feed fails | Public, `Cache-Control: public, max-age=300` |

---

**Hub address:** `hub.betterwaymortgages.ae` points at the same OS deployment. When the browser host starts with `hub.`, the web app shows only the Betterway Hub (client and partner sign-in, mortgage application, client portal, partner pages); `/hub/*` does the same on the OS host. Both `os.` and `hub.` are served by the Cloudflare Worker `betterway-os-edge` ([DEPLOY-CLOUDRUN.md](DEPLOY-CLOUDRUN.md)). `POST /auth` also accepts `{action:'logout'}` and clears the partner cookie, which the website's sign-out uses.

## 1b. Partner Plans & Per-Partner Customisation

Agents (RERA card holders) and affiliates (introducers without a RERA card) share the same portal, dashboard and payout logic. What each partner sees and earns is set by:

1. **Plan** (`partner_plans`, Partners → *Plans & Portal Content*): audience (agents, affiliates or both), payout model (share of Betterway fee, percent of loan, or flat fee per case), payout target in days, a bonus tier (extra share after N disbursed cases), an invite bonus, and an on/off switch per portal feature. Only **Owner** and **Office Admin** can create or edit plans (`finance.commissions_50_50`).
2. **Per-partner overrides** (Partners → *Plan & features*, `GET`/`PUT /api/v1/partners/:id/terms`): assign a plan, set custom payout terms that replace the plan's, switch individual features on or off, and choose the partner's Betterway contact. Changing the plan or payout terms needs **Owner** / **Office Admin**; features and contact need partner-admin rights (`pipeline.partners_admin`). Every change is audited. These fields are read-only through the generic `/api/e/partner_agencies` CRUD.
3. **On approval**, a partner with no plan gets the Active plan marked *Give to New Partners on Approval* for their type (a plan for agents only or affiliates only wins over one for both). The pending list shows which plan that will be, and the assignment is audited. With no such plan, the partner keeps the split agreed at approval (`default_split_pct`) with a 30-day payout target and default features.
4. **Starting plans:** while no plan exists, the reference seed creates *RERA Agent Standard* and *Affiliate Standard*, both 40% of Betterway's bank-paid fee paid within 14 days of disbursal, with default features, and both marked for new partners. Owners can rename, change, unmark or archive them, and they are not re-created. The public website never publishes the percentage.

Portal content is managed by partner admins: bank updates (`partner_announcements`) and documents / tutorials (`partner_resources`), each targeted at agents, affiliates or both.

Privacy: partners never see a client's phone, email, income, documents or rate. Lender names appear only when the plan or partner has *Lender names* switched on (off by default). Payouts still go only to verified corporate accounts with Dual-Owner approval; the portal's readiness checklist tells partners what is missing (agreement, licence, company bank account, TRN when VAT registered).

---

## 2. Signatures, Visitor IP Relay & Cookie Isolation

- **HMAC Body Verification (`src/server/lib/website-security.ts`):** Every intake webhook checks `x-betterway-signature: sha256=<hex>` computed with `BW_INTAKE_HMAC_SECRET`. When `x-betterway-timestamp` is supplied (or `BW_REQUIRE_SIGNATURE_TIMESTAMP=true`), replay timestamps older than 5 minutes are rejected. In `NODE_ENV=production`, a missing secret fails closed with `503`.
- **Signed Visitor IP Relay:** Visitor IPs arrive via `x-betterway-client-ip`, `x-betterway-relay-ts` (5-minute window), and `x-betterway-relay-sig` (HMAC of `${ip}|${ts}`). Unverified headers are ignored.
- **Portal Cookie Scoping:**
  - Client portal sessions use `bw_client_portal_session` signed with `BW_CLIENT_PORTAL_SECRET` (or `BW_SESSION_SECRET`). `sanitizeCaseLoginForClient` strips staff notes, internal rates, and storage object keys.
  - Partner sessions use `bw_partner_session` signed with `BW_PARTNER_PORTAL_SECRET` (or `BW_SESSION_SECRET`). Partners view only referral first name, pipeline stage, loan amount, and payout status (lender name only when enabled for their plan).
- **Role Governance:** Website CMS offer publishing (`/api/website/offers/:id/publish`) and partner approvals/payouts enforce **Co-Owner** / **Management** RBAC checks server-side (`src/server/routes/website.ts`, `src/server/routes/partner-portal.ts`).

---

## 3. Required Configuration

| Variable | Description |
|---|---|
| `BW_INTAKE_HMAC_SECRET` | Shared 32+ byte secret matching the website Worker (`openssl rand -hex 32`) |
| `BW_SESSION_SECRET` | Signing secret for Client and Partner portal HMAC cookies (`bw_client_portal_session`, `bw_partner_session`); staff `bw_sid` sessions use 256-bit opaque DB-backed tokens keyed with `APP_SECRET` (`pv` fingerprint) |
| `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET` | Optional dedicated secrets for client and partner portal cookies |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (or `R2_*`) | Required for private `client-vault` document storage |
| `WEBSITE_URL` | `https://betterwaymortgages.ae` |
| `CORS_ALLOWED_ORIGINS` | `https://os.betterwaymortgages.ae,https://betterwaymortgages.ae` |

Tests: `npx tsx tests/website-compat.ts` and `npx tsx tests/team-activity-and-enquiries.ts`.
