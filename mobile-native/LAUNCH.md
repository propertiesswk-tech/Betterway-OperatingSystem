# Launching Betterway OS on Google Play (`com.betterwaymortgages.os`)

Betterway OS Mobile (v4.12.0, Android `versionCode 65`, `minSdkVersion 26`, `targetSdkVersion 36`, URI scheme `betterwayos://`) connects exclusively to `https://os.betterwaymortgages.ae` (`app.json` → `extra.apiBaseUrl` and `src/lib/server-trust.ts`). No other host is compiled in, and the sign-in screen exposes no server switcher.

Team chat, client WhatsApp messages, and voice and video calling live in the standalone **Betterway Inside** Android app; Betterway OS links directly to it from Home and Utilities.

## 1. Google Play Store Listing & Compliance

| Field | Value |
|---|---|
| Package ID | `com.betterwaymortgages.os` (in-place upgrade over v4.0.0 build 48) |
| App name | Betterway OS |
| Category | Business |
| Audience | Authorized internal mortgage brokerage staff (18+, work account required) |
| Privacy Policy URL | `https://os.betterwaymortgages.ae/privacy` |
| Terms and copyright | `https://os.betterwaymortgages.ae/legal` |
| Contact email | `info@betterwaymortgages.ae` |
| Account Deletion | Managed via the Office Administrator role (`https://os.betterwaymortgages.ae/privacy`) |
| Store Assets | `store/icon-512.png` (512 × 512 PNG) and `store/feature-graphic-1024x500.png` (1024 × 500 PNG) |

## 2. Permissions & Play Console Declarations

- `CAMERA`: Live photo and reception code at check-in, live photo on arrival at a visit, multi-page document scan to PDF, and photos added to cases, tasks and enquiries.
- `RECORD_AUDIO` / `MODIFY_AUDIO_SETTINGS` / `BLUETOOTH_CONNECT`: Voice messages and calls, started by the user.
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`: Location at check-in and check-out, and on visits the person starts (no background location permission requested in store builds).
- `USE_BIOMETRIC` / `USE_FINGERPRINT`: App unlock and biometric confirmation for Dual-Owner approvals.
- `POST_NOTIFICATIONS`: Approvals, bank case handoffs, task assignments, and attendance alerts.
- `USE_FULL_SCREEN_INTENT`, `MANAGE_OWN_CALLS` & `FOREGROUND_SERVICE_*` (phone call, microphone, camera): Declared under Play Console calling category for native LiveKit / CallKit voice and video bridges.

## 3. Firebase Push & Release Signing

1. Add an Android app with package `com.betterwaymortgages.os` in Firebase Console and download `google-services.json`.
2. Supply `GOOGLE_SERVICES_JSON` to EAS or CI, and configure `FCM_SERVICE_ACCOUNT_JSON` on the production Betterway OS server.
3. Configure upload keystore secrets (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) and set `BW_REQUIRE_RELEASE_SIGNING=true` so `plugins/with-release-signing.js` fails closed if signing credentials are missing.

## 4. Build & Submit

```bash
cd mobile-native
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile production
npx eas-cli@latest submit --platform android --profile production
```

Use `--profile preview` to generate an installable APK for internal QA across Owner, Management, and Advisor roles before promoting the signed `.aab` to Production.

## 5. Pre-Release Verification Checklist (Role-Based)

- Sign in as an **Owner** account: verify `Command`, `Pipeline`, `Approvals`, and `Team` tabs (Inbox hidden), biometric approval gating, and 2-of-2 Dual-Owner status.
- Sign in as a **Management** account (Team Manager / Operations Manager / Office Admin): verify `Today`, `Pipeline`, `Tasks`, and `Team` tabs.
- Sign in as an **Advisor / Staff** account: verify `Today`, `Pipeline`, `Tasks`, and `Me` tabs, *All desks*, *Calls*, leave requests, Advisor Desk CRUD, Mortgage Academy quiz submission, and all 12 UAE CBUAE calculators.
- Verify the update banner, and that *Privacy policy* and *Terms and copyright* open from *Me*.
- Declare the same data in Play Console as in `https://os.betterwaymortgages.ae/privacy`: name and work email, precise location while the app is in use (check-in, check-out and visits, kept 90 days), live photos at check-in and on arrival (kept 90 days), photos and files the user adds, voice messages, and the notification token. Encrypted in transit, never sold, not used for ads.

## 6. iPhone & iPad Access (Safari PWA)

There is no iOS App Store binary. iPhone and iPad staff open `https://os.betterwaymortgages.ae` in Safari and select **Share → Add to Home Screen** for full-screen access with Web Push notifications.
