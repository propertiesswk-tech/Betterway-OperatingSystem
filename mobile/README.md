# Betterway Mortgages — native Android app

A true native app (React Native + Expo SDK 58, Expo Router, native tab bars, Material Symbols, Face ID / fingerprint) for the Betterway team. It talks to the same Betterway OS API (`/api/v1`) as the web app, so owners and staff see one live system.

App id on Google Play: `com.betterwaymortgages.os` (same id as the old Capacitor wrapper, so installs upgrade in place).

## What each role gets

| | Owners | Supervisors | Advisors & staff |
|---|---|---|---|
| Home | **Command**: loan book, expected DSA, EIBOR, "Needs you now" (approvals, critical/overdue tasks, field visits), pipeline funnel, team pulse, deadlines, alerts | Command | **Today**: progress, check-in/close, quick actions, my tasks, my clients |
| Tabs | Command · Approvals · Pipeline · Team · Inbox | Home · Tasks · Pipeline · Team · Inbox | Today · Tasks · Pipeline · Inbox · Me |

How owners and staff stay connected:
- Owner assigns a task from **Team → person → Assign task** (or any case) → it appears in that person's **Tasks** tab.
- Staff tick tasks done → owner's Command and Team screens update.
- Direct messages and desk channels (**Inbox**) are the same threads as Betterway Inside on the web.
- Approvals (payouts, seals, leave, deletes) require the owner's Face ID / fingerprint; 2-of-2 items show which owner approved first.
- Staff check in by scanning the reception QR (GPS + geofence), and submit the daily close before check-out; owners see attendance on Command/Team.

## Utilities

Open **Utilities** from the ⚡ icon on Command/Today or from Me/Profile.

| Web OS utility | Betterway app |
|---|---|
| Field Day Pack: reception QR, field duty GPS, daily report, inspection | Geofenced office check-in, field duty (GPS visits, waypoints, SOS), GPS-pinned field meeting report with photos, daily close |
| UAE calculators (8) + sqft/sqm, FX, PDC, public QR | 12 Betterway OS calculators (EMI, 50% DBR, cash-to-close, buyout, prepayment, rent vs buy, off-plan vs ready, yield & DSCR, EIBOR shock, card limits, DSA/Golden Visa/age, FX) + area converter, PDC cheque schedule, quick quote, branded QR generator |
| Word Studio | Letter studio: templates, drafts synced with the web studio (owner seal), branded PDF export |
| PDF, OCR & camera scan | Multi-page camera scan → PDF → share; Emirates ID / salary / expiry extraction (PII-masked) from text |
| Real-estate translator | Mortgage glossary: approved terms in 8 languages (the server locks key terms; it does not translate full sentences) |
| Unified search | Role-scoped search across cases, enquiries, banks, developers, communities |
| Data hub / Excel | 2026 bank matrix, master backup, 50 data exports → share sheet (server role gates apply) |

`src/lib/shared/` holds byte-for-byte copies of the web OS calculation engines and Excel catalog; `tests/mobile-native-app.test.ts` fails if they drift.

### Geofencing
- **Check-in**: live distance to the office (from `GET /api/v1/attendance/checkin`). When the office geofence lock is on and you're outside the radius, the scanner stays closed. The server still makes the final check (GPS + rotating QR).
- **Arrival reminders** (Me → Office arrival reminders, opt-in): OS region monitoring notifies on arriving ("check in") and leaving ("submit daily close"). It needs "Always" location permission. Android declares `ACCESS_BACKGROUND_LOCATION`, so a Play Store listing must include the background-location declaration.

## Run locally

```bash
cd mobile
npm install
npx expo run:android
```

Point at another server with `EXPO_PUBLIC_API_URL=https://staging.example.com`. `npx expo start --web` renders a browser preview for UI work only (no keychain).

Checks: `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform android`.

## Builds

`.github/workflows/mobile-android.yml` runs on pushes touching `mobile/**`:
- **Android**: `expo prebuild` → Gradle → `Betterway-Mortgages-Android-v4.0.0.apk` (sideload) and `.aab` (Play Store). Signed with the `ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` / `ANDROID_KEY_PASSWORD` secrets (`plugins/with-release-signing.js`); without them it falls back to the debug key.
- **iPhone**: there is no iOS build. iPhone users open `https://os.betterwaymortgages.ae/app` in Safari, tap Share, then **Add to Home Screen**: the same screens and sign-in, always current.
- On `main`, artifacts are published to the `mobile-latest` GitHub release, titled with the build number (`… build 44 …`). Raise `versionCode` / `versionCode` in `app.json` for every release: staff whose phones run an older build get an update popup on the web dashboard (every hour until they install it) and an alert and banner on the app's home screen.

`android/` is generated (Continuous Native Generation) and not committed; change native config in `app.json` or `plugins/`.

## Server contract

The app signs in with `POST /api/v1/auth/login` and header `X-BW-Client: native`; the server then returns the signed session token, which the app keeps in the Keychain/Keystore and sends as `Authorization: Bearer`. Sessions last 24 h and are renewed by `/api/v1/auth/me` (on start, on return to the foreground and every 30 minutes), so a phone in daily use stays signed in; a password change on any device signs the app out. With quick sign-in on, the app re-signs in with Face ID / fingerprint. Signing out detaches the phone's notification and call-ring tokens first. Every request also carries `X-BW-App-Build`, `X-BW-App-Version` and `X-BW-App-Platform`, which the update alert uses.
