# Betterway OS v5 Mobile Apps (Dual Native Android + iOS Safari PWA)

Betterway Mortgages distributes two dedicated native Android apps built on **Expo SDK 58 + React Native 0.88.1** alongside a zero-store **iPhone / iPad Safari PWA**. Both native Android apps lock strictly to `https://os.betterwaymortgages.ae` (`src/lib/server-trust.ts`), apply the Sovereign DIFC light palette (`#F1EFE9` / `#FFFFFF` / `#070E1A` / `#0E6954` / `#D7B158`), and require `minSdkVersion 26` / `targetSdkVersion 36`.

| Platform / App | Package ID & Version | Workflow & Portal | Core Purpose |
|---|---|---|---|
| **Betterway OS** (`mobile-native/`) | `com.betterwaymortgages.os` · v`4.2.0` (`versionCode: 50`) | `.github/workflows/mobile-android.yml` (`mobile-latest`, `/get-app`) | Full brokerage operations: Command / Today, 2-of-2 Biometric Owner Approvals, 12-stage Pipeline, Advisor Desk, 12 CBUAE Calculators, Document Studio & Scan-to-PDF, Reception QR Check-in, Field Duty GPS/SOS, Mortgage Academy |
| **Betterway Inside** (`mobile-inside/`) | `com.betterwaymortgages.inside` · v`1.2.1` (`versionCode: 5`) | `.github/workflows/inside-native-build.yml` (`inside-latest`, `/get-inside`) | Always-on messenger & dialer: Kotlin `BwLiveService` foreground SSE + live-ack, LiveKit voice/video calling (`IncomingCallActivity`), Zadarma Cloud PBX dialer, WhatsApp Business inbox, masked Client Vault with `FLAG_SECURE`, Advisor Desk, Mortgage Academy |
| **iPhone / iPad PWA** | Safari → `https://os.betterwaymortgages.ae` → **Add to Home Screen** | Served directly from `public/manifest.webmanifest` & `public/inside-manifest.webmanifest` | Instant web-pushed mobile workspace with zero App Store binary |

---

## 1. Betterway OS (`mobile-native/` — `com.betterwaymortgages.os`)

- **Role-Adaptive Tabs (`NativeTabs`):**
  - **Co-Owner (`OWNER`):** `Command` · `Approvals` · `Pipeline` · `Team`
  - **Management (`TEAM_MANAGER`, `OPERATIONS_MANAGER`, `OFFICE_ADMIN`):** `Today` · `Tasks` · `Pipeline` · `Team`
  - **Advisor / Staff (`ADVISOR`, `HR_MANAGER`, `IT_MARKETING`):** `Today` · `Tasks` · `Pipeline` · `Me`
  - *Note:* Team Inbox is hidden in `mobile-native/` because messaging and PBX calling live in **Betterway Inside** (`betterwayinside://`).
- **Byte-Identical Mortgage Math (`src/lib/shared/`):** `types.ts`, `cbuae-math.ts`, `uae-calculators.ts`, `banks.ts`, and `workflow.ts` remain byte-for-byte identical to `src/shared/mortgage/` (enforced in CI by `tests/mobile-native-parity.ts`).
- **Update Detection:** Sends `X-BW-Client: native` and `X-BW-App-Build: 50`, polling `GET /api/v1/mobile/update-status` and `/api/v1/public/mobile-release`.
- **Store Checklist:** See [`mobile-native/LAUNCH.md`](../mobile-native/LAUNCH.md).

---

## 2. Betterway Inside (`mobile-inside/` — `com.betterwaymortgages.inside`)

- **Native Kotlin `BwLive` Module (`mobile-inside/modules/bw-live/`):**
  - `BwLiveService.kt`: maintains a persistent foreground SSE connection to `GET /api/inside/stream`, posts `POST /api/inside/live-ack` so FCM alerts never duplicate active notifications, and survives device reboot (`BwBootReceiver`).
  - `BwLiveModule.kt`: exposes ref-counted `acquireScreenSecure()`, `releaseScreenSecure()`, and `resetScreenSecure()` to toggle Android `WindowManager.LayoutParams.FLAG_SECURE` across all Client Vault and lead assignment screens.
  - `IncomingCallActivity.kt`: lock-screen ringing UI forwarding `video`, `group`, `title`, and `roomName` parameters cleanly into LiveKit call rooms.
  - `BwLiveNotifier.kt` / `BwLiveReceiver.kt`: grouped notifications with inline **Reply** and **Mark as read**.
- **Privacy Policy & Store Checklist:** Public privacy policy served at `https://os.betterwaymortgages.ae/privacy` (`public/privacy.html`). Play Store declarations live in [`mobile-inside/PLAY-STORE.md`](../mobile-inside/PLAY-STORE.md).

---

## 3. Building & Signing in CI

1. **Betterway OS (`mobile-android.yml`):** Runs on `CI` completion on `main`, matching branch pushes, or `workflow_dispatch`. Uses `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, and optional `GOOGLE_SERVICES_JSON_BASE64`. Publishes `mobile-latest` release and notifies `POST /api/v1/public/mobile-release`.
2. **Betterway Inside (`inside-native-build.yml`):** Builds `mobile-inside/` APK + Play Store AAB with Gradle, publishes `inside-latest` release, and notifies `POST /api/v1/public/inside-release`.

Local verification from repository root:

```bash
npx tsx tests/mobile-native-parity.ts
npx tsx tests/mobile-inside-parity.ts
```
