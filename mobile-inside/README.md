# Betterway Inside — Native Android Messenger & Calling Suite

Betterway Inside (`com.betterwaymortgages.inside`, Expo 58 / React Native 0.88, v1.2.1 build 5) is the native Android messenger, Cloud PBX dialer, Client Privacy Vault, and Advisor Desk companion for **Betterway Mortgage Broker L.L.C** (DET Licence 1193921 · DUL CC5804). It connects directly to `https://os.betterwaymortgages.ae` in the Sovereign DIFC light theme (`#F1EFE9` / `#FFFFFF` / `#070E1A` / `#0E6954` / `#D7B158`).

| Tab | What it does |
| --- | --- |
| **Chats** | Internal 1:1 and group chats (replies, reactions, live SSE updates) plus WhatsApp Business inbox and masked Vault messaging. |
| **Calls** | **Team**: LiveKit voice and video calls with colleagues (1:1 and group). **Phone line**: Zadarma Cloud PBX call history, click-to-call dial pad, and SMS. |
| **Leads** | Masked Client Vault with Android `FLAG_SECURE` screenshot/screen-recording protection active on every Vault screen. Log masked calls, WhatsApp, SMS, and follow-up remarks; Co-Owners can create, assign, recall, or run audited PII reveals. |
| **Desk** | Advisor Desk for daily UAE mortgage cases, bank logins, property valuations, NOC/trustee tracking, and client/agent contacts on the 12-stage mortgage pipeline. |
| **You** | Live connection & Cloud PBX extension status (never exposes PBX account balance), **Instant Alerts** health checks, biometric lock, **Betterway Mortgage Academy**, app version `1.2.1 (build 5)`, and OTA update notice. |

## Always-On Native Foreground SSE (`modules/bw-live`)

- **App open**: XHR Server-Sent Events stream to `GET /api/inside/stream` with exponential backoff and automatic reconnect on foreground resume.
- **App closed**: Native Kotlin module `modules/bw-live` (`com.betterwaymortgages.inside.live.BwLiveService`) keeps a persistent foreground SSE connection open with automatic restart on boot, package update, and network change.
  - Posts `POST /api/inside/live-ack` (`{ eventId, deviceToken, ttlSec }`) so FCM push alerts never duplicate live events.
  - Grouped chat notifications with inline **Reply** and **Mark as read** actions (`BwLiveNotifier.kt`, `BwLiveReceiver.kt`).
  - Full-screen lock-screen incoming call screen (`IncomingCallActivity.kt`) with native ringtone and Answer / Decline buttons.
  - `BwLiveModule.setScreenSecure(enabled: Boolean)` toggles `WindowManager.LayoutParams.FLAG_SECURE` on Vault Leads screens.

## Develop & Verify

```bash
cd mobile-inside
npm ci
npm run typecheck
npm test
npx expo start
```

Package: `com.betterwaymortgages.inside` · URL scheme: `betterwayinside://` · Privacy Policy: `https://os.betterwaymortgages.ae/privacy`.
See [PLAY-STORE.md](PLAY-STORE.md) for the Google Play Store release checklist and permission declarations.
