# Betterway OS

The back-office system of Betterway Mortgages, a licensed mortgage broker in Dubai. Staff run every mortgage case
here, from the first enquiry to disbursal and commission. It also serves the client portal and the partner-agent
portal that clients and agents use on the public website.

| | |
|---|---|
| Stack | Next.js 15 (App Router), React 19, TypeScript, Supabase (Postgres, Auth, Storage), Node 22 |
| Live address | `https://os.betterwaymortgages.ae` (behind Cloudflare) |
| Hosting | AWS Amplify, connected to this repository: each merge to `main` goes live at `os.betterwaymortgages.ae` (DNS on Cloudflare), and pull requests get an Amplify preview. An optional ECS Fargate stack (`infra/aws/betterway-os-ecs.yaml`) is described in [docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md). |
| Mobile | Native Android app in [`mobile/`](mobile/README.md) using the same API; iPhone runs the same OS from Safari (Share → Add to Home Screen) |
| Website | betterwaymortgages.ae (separate repository) relays applications, portal and partner requests here; see [docs/WEBSITE_INTEGRATION.md](docs/WEBSITE_INTEGRATION.md) |

## Run it

```bash
npm ci
cp .env.example .env.local        # fill in Supabase keys and secrets, or set NEXT_PUBLIC_DEMO_MODE=true to run offline
npm run dev                       # http://localhost:3001
npm run typecheck
npm run test:ci                   # every offline test (no database needed); CI runs this
npm run build && npm start        # production build on port 3001
```

Database: apply `supabase/migrations/001` to `010` in order (`npm run db:migrate`), then `npm run seed`. The seed never
uses a shared password: set `BW_DEFAULT_STAFF_PASSWORD` (12+ characters) first, or it prints a one-time password for
each new account. Demo sign-in works only when `NEXT_PUBLIC_DEMO_MODE=true` outside production.

## What it does

Staff screens live under `/os`. The sidebar (`src/lib/os-nav.ts`) shows each person only what their role allows.

| Area | What staff do there |
|---|---|
| Owner workspace | Today's numbers, one list of decisions to approve, private deals, closing files, bulk lead import, combined accounts and VAT |
| Team today | Who is in, cases by stage, manager approvals, delete requests, calendar |
| Leads and CRM | Daily enquiries with permanent reference numbers, assignment rules, client vault with masked numbers, WhatsApp and email threads, follow-ups |
| Cold calling | Calling sheet with remarks, follow-up desk, conversion to leads |
| Deals board | Every case on the 12-step pipeline, from enquiry (01) to client care (12) |
| Mortgage desk and cases | Eligibility by CBUAE rules, DBR and statements, three-bank proposals, case logins with co-borrowers, bank logins, valuations, disbursals |
| Sales and disbursal | Mandate and key facts statement, pre-approvals, Form F, developer NOC, DLD transfer, final offer letters, manager cheques, rate-reset watch, refunds |
| Documents | Client document vault, Document Studio (40+ templates on letterhead), PDF and scan tools |
| Accounts and expenses | Tax invoices, receipts, commission splits, supplier bills, payments, bank matching, P&L and VAT 201, expense sheet and petty cash |
| Compliance | KYC, CBUAE and RERA centre, AML and goAML, trade licences, advisor cards, risk cases |
| Website and partners | Website studio (offers and updates on the public site) and **Partner agents**: approve agents who apply online and record their payouts |
| Team and HR | Staff master list, roles and access, directory, reception QR check-in and kiosk, attendance, leave, visas, WPS payroll, warnings |
| Communication | Betterway Inside (team channels), Betterway Phone (softphone and meetings), field visits with GPS and SOS |
| Tools | Calculators, translator, OCR, search, AI assistant, academy, mobile app install, look and layout settings |

**Client portal** (`/portal`, and on the website at `/portal/login`): each client sees only their own case, its stage,
their documents and messages, and the status of each bank application.

**Partner portal** (on the website at `/partners/*`): approved agents see their referrals' first names and stages and
their commission status, nothing more.

## Roles

`OWNER`, `TEAM_MANAGER`, `OPERATIONS_MANAGER`, `HR_MANAGER`, `IT_MARKETING`, `ADVISOR` and `OFFICE_ADMIN`.
The capability matrix is in `src/lib/auth/rbac.ts`; route gating is in `src/middleware.ts`. Staff accounts and their
roles are managed in the OS (Team → Staff master list), not in this repository's documents.

## Documents

| Document | What it covers |
|---|---|
| [SECURITY.md](SECURITY.md) | Access model, controls, production checklist |
| [docs/AWS_CLOUDFLARE_DEPLOYMENT.md](docs/AWS_CLOUDFLARE_DEPLOYMENT.md) | Hosting on AWS ECS Fargate behind Cloudflare, runtime secret, scheduled jobs |
| [docs/WEBSITE_INTEGRATION.md](docs/WEBSITE_INTEGRATION.md) | Applications, client portal, partner portal and leads from the website |
| [docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md](docs/BETTERWAY_OS_LOCKED_BASELINE_RECORD.md) | Locked brand, lifecycle terms and CBUAE formulas |
| [docs/HISTORY.md](docs/HISTORY.md) | What changed, release by release |
| [mobile/README.md](mobile/README.md), [mobile/LAUNCH.md](mobile/LAUNCH.md) | Mobile app, and launching it on the stores |
| [tools/hikvision-relay/README.md](tools/hikvision-relay/README.md) | Office door fingerprint terminal to attendance |

**Keeping documents current:** a change that alters behaviour, a route, a variable or a deployment step updates the
matching document in the same pull request, and adds a line to `docs/HISTORY.md`. Documents name roles, never people;
`tests/docs-hygiene.test.ts` fails CI if a staff member's name, a personal path or an account handle appears in them.
