# Launching Betterway OS on Google Play (`com.betterwaymortgages.os`)

Betterway OS Mobile (v4.2.0, Android `versionCode 50`, `minSdkVersion 26`, `targetSdkVersion 36`, URI scheme `betterwayos://`) connects exclusively to `https://os.betterwaymortgages.ae` (`app.json` → `extra.apiBaseUrl` and `src/lib/server-trust.ts`). No other host is compiled in, and the sign-in screen exposes no server switcher.

Team chat, client WhatsApp lines, and VoIP calling live in the standalone **Betterway Inside** Android app; Betterway OS links directly to it from Utilities.

## 1. Google Play Store Listing & Compliance

| Field | Value |
|---|---|
| Package ID | `com.betterwaymortgages.os` (in-place upgrade over v4.0.0 build 48) |
| App name | Betterway OS |
| Category | Business |
| Audience | Authorized internal mortgage brokerage staff (18+, work account required) |
| Privacy Policy URL | `https://os.betterwaymortgages.ae/privacy` |
| Account Deletion | Managed via the Office Administrator role (`https://os.betterwaymortgages.ae/privacy`) |
| Store Assets | `store/icon-512.png` (512 × 512 PNG) and `store/feature-graphic-1024x500.png` (1024 × 500 PNG) |

## 2. Permissions & Play Console Declarations

- `CAMERA`: Reception QR check-in and multi-page document scan to PDF.
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`: Foreground geofence verification at office check-in and GPS-pinned field visits (no background location permission requested in store builds).
- `USE_BIOMETRIC` / `USE_FINGERPRINT`: App unlock and biometric confirmation for Dual-Owner approvals.
- `POST_NOTIFICATIONS`: Approvals, bank case handoffs, task assignments, and attendance alerts.
- `USE_FULL_SCREEN_INTENT` & `FOREGROUND_SERVICE_*`: Declared under Play Console calling category for native LiveKit / CallKit voice and video bridges.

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

- Sign in as an **Owner** account: verify `Command`, `Approvals`, `Pipeline`, and `Team` tabs (Inbox hidden), biometric approval gating, and 2-of-2 Dual-Owner status.
- Sign in as a **Management** account (Team Manager / Operations Manager / Office Admin): verify `Today`, `Tasks`, `Pipeline`, and `Team` tabs.
- Sign in as an **Advisor / Staff** account: verify `Today`, `Tasks`, `Pipeline`, and `Me` tabs, Advisor Desk CRUD, Mortgage Academy quiz submission, and all 12 UAE CBUAE calculators.
- Verify `/api/v1/mobile/update-status` banner and `https://os.betterwaymortgages.ae/privacy` accessibility.

## 6. iPhone & iPad Access (Safari PWA)

There is no iOS App Store binary. iPhone and iPad staff open `https://os.betterwaymortgages.ae` in Safari and select **Share → Add to Home Screen** for full-screen access with Web Push notifications.
