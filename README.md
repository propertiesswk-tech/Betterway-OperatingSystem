# Betterway OS (v5)

The internal brokerage system of **Betterway Mortgage Broker L.L.C** (trading as **Betterway Mortgages**, Dubai DET Licence `1193921`, DUL `CC5804`). It covers UAE mortgage advice from the first call and the CBUAE eligibility check, through the 12-stage bank case, to disbursal, commissions, compliance, HR and payroll, the client and partner portals, and staff calls and chat.

This software belongs to the company and is not open source. See [LICENSE](LICENSE).

| Part | Details |
|---|---|
| **Server** | **Fastify 5** on **Node.js 22**, port `8080` (`src/server/`, bundled to `dist/server/index.mjs`) |
| **Web app** | **Vite 7 + React 19 + TypeScript + Tailwind CSS v4** (`src/web/`, built to `dist/web/` and served by the server) |
| **Database** | **PostgreSQL** in live use (schema `betterway`, through `src/server/pgbridge.ts`), or **SQLite** (`DATA_DIR/betterway.db`) for local work |
| **Live address** | `https://os.betterwaymortgages.ae`; Betterway Hub for clients and partners `https://hub.betterwaymortgages.ae`; public website `https://betterwaymortgages.ae` |
| **Live hosting** | **Google Cloud Run** behind **Cloudflare**. Every change merged to `main` goes live by itself once the checks pass. See [docs/DEPLOY-CLOUDRUN.md](docs/DEPLOY-CLOUDRUN.md) |
| **Other hosting (prepared, not in use)** | AWS Lightsail / EC2 with Docker Compose ([docs/DEPLOY-LIGHTSAIL.md](docs/DEPLOY-LIGHTSAIL.md)); AWS ECS Fargate ([docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md)) |
| **Phone apps** | **Betterway OS** (`mobile-native/`, `com.betterwaymortgages.os`, 4.16.0 build 69) and **Betterway Inside** (`mobile-inside/`, `com.betterwaymortgages.inside`, 1.4.0 build 16) for Android. iPhone and iPad use the web app from Safari. See [docs/MOBILE-APP.md](docs/MOBILE-APP.md) |

---

## Local Development and Checks

```bash
npm ci
cp .env.example .env              # optional: set DATABASE_URL for PostgreSQL, or run on local SQLite (DATA_DIR=./data)
npm run dev                       # server (8080) and Vite together
npm run typecheck                 # TypeScript check
npm run build                     # builds dist/web and dist/server/index.mjs
npm start                         # runs the built version on http://0.0.0.0:8080
```

Tests:

```bash
npm test                          # all 56 test suites (same as npm run test:all)
npm run test:audit                # only the check for other companies' names and dead paths
npm run test:e2e                  # browser test of the web app
RUN_PLAYWRIGHT=1 npm test         # all suites, then both browser tests
npx tsx tests/hr-desk.ts          # one suite on its own
```

The list of all suites is in `tests/run-all.mjs`. CI (`.github/workflows/ci.yml`) runs a shorter list: the 19 suites in `tests/run-all.sh`, the browser test, and the database suites on PostgreSQL 16. Run `npm test` before you merge, because CI does not cover the other suites.

> **First passwords in production:** `src/server/seed.ts` never sets a shared default password when `NODE_ENV=production`. Set `BW_DEFAULT_STAFF_PASSWORD` (12 or more characters) or one password per role (`OWNER_PASSWORD`, `OWNER2_PASSWORD`, `ADMIN_PASSWORD` and so on), or let the first start create a one-time password for each new account. One-time passwords are printed once in the server log and must be changed at first sign-in. These variables are read only when an account is first created.

---

## What It Does

What each desk is for is in [docs/SIDEBAR-GUIDE.md](docs/SIDEBAR-GUIDE.md).

- **My Day** (`/owner`, `/home`, `/advisor-desk`, `/my-work`, `/daily-work`, `/my-team`, `/my-expenses`): the day's calls, tasks and handovers, daily work and the plan for the next day, and expenses. In *My Team* a manager opens the full record of each person in their team and can report it to the Owners, who decide. HR follows up open cases, leads and tasks of all staff there. A person can be in several teams and lead some of them.
- **Leads & Mortgage Cases** (`/pipeline`, `/case-groups`, `/crm`, `/enquiries`, `/assign-work`, `/team-leads`, `/calling-lists`, `/mortgage-desk`, `/statement-check`, `/bank-forms`, `/coordinator` and the record lists for valuations, final offers, NOCs, cheques and transfers): the 12 stages from `01` Enquiry to `12` Client Care, with the CBUAE eligibility check, 1 to 3 bank proposals, bank statement checks and case logins with co-applicants. A *Case Group* brings together the people of one case, with updates and follow-ups.
- **Enquiries** (`/enquiries`): everything people send from the website, live chat, the Hub, partners and the client portal, answered from one list. The team is alerted at once and again after one hour without an answer.
- **Company Operations** (`/decisions`, `/owner-suite`, `/dashboard`, `/reports`, `/calendar`, `/meetings`, `/partners`, `/website-studio`, `/recycle-bin`): approvals by both Co-Owners, reports, partners, the public website and delete requests.
- **HR & Team** (`/team`, `/hr-desk`, `/company-vault`, `/attendance-sheet`, `/pay-salaries`, `/check-ins`, `/reception-qr`, `/digital-cards`, `/warnings`, `/field-duty`, `/academy`): staff files, leave, salary certificates, the monthly attendance sheet, salaries paid from it with payslips and the WPS `.SIF` bank file, check-ins and visits with a live photo that a manager can approve (`/check-in`, `/check-ins`), the reception code, business cards and the Mortgage Academy.
- **Accounts & Compliance** (`/expenses`, `/commissions`, `/invoice-designer`, `/finance/bank-import`, `/finance/year-end`, `/compliance`): VAT invoices, commission splits, bank matching, VAT 201 and KYC / AML / goAML records.
- **Tools** (`/studio`, `/word-studio`, `/document-tools`, `/calculators`, `/translator`, `/ai`): 40 built-in document templates, PDF and picture-to-text tools that run on our own server, 12 calculators and an AI assistant that hides client details.
- **Betterway Inside** (`/inside` and `mobile-inside/`): team chat, voice and video calls between colleagues, a record of client calls and WhatsApp messages (sent from the person's own phone), and the masked Client Vault.
- **Printed material** (`print-kits/`): company brochure, staff client booklets and checklists, reception posters. Change the `.html` file, open it in Chrome and save it as PDF next to it (A4, no margins, background graphics on).
- **Betterway Hub** (`https://hub.betterwaymortgages.ae`, or `/hub`): one address for clients and partners. A client applies, signs in, uploads papers and writes to us, and sees only their own case. A partner sees only the first name, stage and payout of the clients they sent. Messages arrive live in *Enquiries*.
- **Button guide:** *Guide* at the top of every page explains the page, each button and each box in plain words. The texts are in `src/shared/guide/`.

---

## Roles

Seven roles: `OWNER` (two equal Co-Owners) · `OFFICE_ADMIN` · `TEAM_MANAGER` · `OPERATIONS_MANAGER` · `HR_MANAGER` · `IT_MARKETING` · `ADVISOR`

Access is fixed in the code by department and role (`src/shared/rbac-matrix.ts`, `src/shared/bw-staff-access.ts`) and enforced on the server (`src/server/lib/rbac-enforce.ts`, `src/server/engine.ts`). *Settings › Roles & Access* shows it but cannot change it; to change what a person opens, an Owner changes their role in *Staff Accounts*.

Documents in this repository describe **roles only**: never staff names, personal computer paths, secrets or other companies' details. The printed kits in `print-kits/` are the exception, because they carry the name on each person's business card.

---

## Legal

| Item | Where |
|---|---|
| Software licence | [LICENSE](LICENSE): all rights belong to Betterway Mortgage Broker L.L.C |
| Privacy policy, terms of use and copyright | `/privacy`, `/terms` and `/legal` on the live address (`public/privacy.html`, `public/legal.html`), linked from sign-in and from both phone apps |
| Licences of the open-source parts used | `/legal/notices.txt` (`public/legal/notices.txt`, made by `scripts/third-party-notices.mjs`) |

---

## Documents

| Document | What it covers |
|---|---|
| [SECURITY.md](SECURITY.md) | Access rules, security controls, privacy, go-live checklist |
| [docs/DEPLOY-CLOUDRUN.md](docs/DEPLOY-CLOUDRUN.md) | **Live hosting:** Google Cloud Run and Cloudflare |
| [docs/OPERATIONS-RUNBOOK.md](docs/OPERATIONS-RUNBOOK.md) | Daily running: updates, logs, passwords, timed jobs, backups, app downloads |
| [docs/POSTGRES.md](docs/POSTGRES.md) | How the two databases work, region and TLS rules |
| [docs/MOBILE-APP.md](docs/MOBILE-APP.md) | Both Android apps and the iPhone web app |
| [docs/WEBSITE_INTEGRATION.md](docs/WEBSITE_INTEGRATION.md) | Website forms, live chat, Enquiries and the Betterway Hub (clients and partners) |
| [docs/SIDEBAR-GUIDE.md](docs/SIDEBAR-GUIDE.md) | Every desk in the menu and why it is needed |
| [docs/SIDEBAR-CLEANUP.md](docs/SIDEBAR-CLEANUP.md) | What was taken off the menu in December 2026, and why |
| [docs/MORTGAGE-WORKFLOW-REVIEW.md](docs/MORTGAGE-WORKFLOW-REVIEW.md) | Findings and fixes in the mortgage calculations and case workflow |
| [docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md](docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md) | Locked brand, company details and CBUAE formulas |
| [docs/V1_BASE_MODEL_RECORD.md](docs/V1_BASE_MODEL_RECORD.md) | The locked first version of v5 |
| [docs/HISTORY.md](docs/HISTORY.md) | What changed, newest first |
| [docs/DEPLOY-LIGHTSAIL.md](docs/DEPLOY-LIGHTSAIL.md) | Other hosting: one AWS server with Docker Compose (not in use) |
| [docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md) | Other hosting: AWS ECS Fargate (not in use) |
| [mobile-native/README.md](mobile-native/README.md), [mobile-native/LAUNCH.md](mobile-native/LAUNCH.md) | Betterway OS app: build, checks, Google Play |
| [mobile-inside/README.md](mobile-inside/README.md), [mobile-inside/PLAY-STORE.md](mobile-inside/PLAY-STORE.md) | Betterway Inside app: build, checks, Google Play |
| [deploy/livekit/README.md](deploy/livekit/README.md) | Voice and video calls (LiveKit) |
| [tools/hikvision-relay/README.md](tools/hikvision-relay/README.md) | Reception fingerprint door terminal |
| `docs/superpowers/` | The original plan and design of v5 (December 2026), kept as history |
