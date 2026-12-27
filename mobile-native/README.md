# Betterway OS — Native Android App (`mobile-native/`)

Canonical native Android companion app for **Betterway Mortgage Broker L.L.C** built with **React Native 0.88.1 + Expo SDK 58 + Expo Router**, locked to the **Sovereign DIFC** light corporate design system (`#F1EFE9` Alabaster canvas, `#FFFFFF` cards, `#070E1A` Midnight Navy, `#0E6954` Sovereign Emerald, `#D7B158` Champagne Gold).

- **Android Package:** `com.betterwaymortgages.os` (in-place upgrade over legacy v4.0.0 build 48)
- **Version:** `4.16.0` (`versionCode: 69`, `minSdkVersion: 26`, `targetSdkVersion: 36`)
- **Deep Link Scheme:** `betterwayos://`
- **Hardcoded Server Origin:** `https://os.betterwaymortgages.ae` (enforced by `src/lib/server-trust.ts`)
- **Privacy Policy:** `https://os.betterwaymortgages.ae/privacy`

## Bottom Bar by Role

| Role | Bottom Tabs |
|---|---|
| **Owner** | `Home` · `Cases` · `Approvals` · `Team` |
| **Management** (Team / Operations / Office Admin) | `Today` · `Cases` · `Tasks` · `Team` |
| **Advisor / Staff** | `Today` · `Cases` · `Tasks` · `Me` |

The round button in the middle opens office check-in, scan to PDF, a quick mortgage quote and a new lead.

> **Note:** Team messaging, client WhatsApp messages, and voice and video calling live in the standalone **Betterway Inside** app (`mobile-inside/`). The Inbox tab is intentionally hidden in `mobile-native/`, and Home and Utilities open `betterwayinside://` with one tap.

## Core Capabilities

The full description of every screen is in [docs/MOBILE-APP.md](../docs/MOBILE-APP.md).

- **Home:** what to do next, three numbers of today, eight shortcuts by role (`src/lib/shortcuts.ts`), then one line for each area: tasks, leads and cases, work done, next-day plan, follow-ups, bank applications, team and office. Everything else is under *All pages*.
- **Assign work (`/assign-work`):** numbers to call, leads and enquiries given to anyone in any department, shared evenly between several people when wanted.
- **My team (`/my-team`, `/person/[id]`, `/staff-report`, `/staff-reports`, `/team-builder`, `/team-leads`):** each person's full record, reports to the Owners and their decisions, teams made in one go, and the leads given to the team.
- **Follow-up, case groups and salaries (`/staff-follow-up`, `/case-groups`, `/pay-salaries`):** what each person has open with questions that wait for an answer, one group for one case, and the month's salaries for HR and the Owners.
- **Enquiries (`/enquiries`):** website, live chat, Hub, partner and client messages, with an alert at once and again after one hour without an answer.
- **Attendance, expenses, business card and button guide (`/attendance-sheet`, `/expenses`, `/digital-card`, `/guide`).**
- **All pages (`/desks`):** the other shortcuts, then the same menu the person has on the web, with record lists, details and forms.
- **Mortgage Desk (`/calculator`):** the full eligibility check and the Proposal Studio (1 to 3 banks, PDF, Excel, WhatsApp), with the same engine as the web.
- **Calls (`/call-sheet`):** the numbers assigned to the person, with call, WhatsApp, report and history.
- **Files on every record:** see, open and add photos and documents on tasks, enquiries, cases and approvals.
- **Leave and HR papers (`/hr`):** request leave, open certificates and slips; approvals for HR, Office Admin and Owners.
- **Advisor Desk (`/advisor-desk`, `/desk/[id]`):** Create and track mortgage cases, bank logins, valuations, NOCs, and contacts synced directly with `/api/advisor-desk/*`.
- **Betterway Mortgage Academy (`/academy`):** Core UAE mortgage modules, Sales Mastery lessons, CBUAE encyclopedia, jargon dictionary, and live quiz grading via `/api/academy*`.
- **12 UAE CBUAE Calculators + Quick Quote:** Byte-locked math engine in `src/lib/shared/` (`types.ts`, `cbuae-math.ts`, `uae-calculators.ts`, `banks.ts`, `workflow.ts`, `desk.ts`) kept byte-for-byte identical to `src/shared/mortgage/`.
- **Dual-Owner Biometric Approvals (`/approval/[id]`):** Biometric confirmation with 1-of-2 and 2-of-2 Dual-Owner status tracking.
- **Field Operations & Governance:** Check-in with a live photo at the office or outside, visits with a live photo on arrival, SOS, check-ins to approve, field reports, daily close, letter studio, multi-page scan to PDF, mortgage glossary, unified search, and Office suite (Home Board, Notes, Invoices, Commissions, Warnings).
- **Live Update Banner (`src/lib/update.ts`):** Polls `/api/v1/mobile/update-status` with `X-BW-Client: native` and `X-BW-App-Build: 69`. Downloads come only from `https://os.betterwaymortgages.ae`. The words of the update message are in `src/shared/app-release-notes.ts` in the OS, one text for each version.

## Local Development & Verification

```bash
cd mobile-native
npm install
npx expo run:android
npm run typecheck
npm test
```

Repository parity test (run from repo root):

```bash
npx tsx tests/mobile-native-parity.ts
```
