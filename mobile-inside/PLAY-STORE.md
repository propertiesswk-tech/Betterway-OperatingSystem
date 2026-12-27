# Betterway Inside on Google Play: Launch Checklist

Everything Google Play requires, in Play Console order. Store graphics are in `store/`.
Package ID: `com.betterwaymortgages.inside` · Version: `1.4.0` · `versionCode`: `16`.

> **Staff-only distribution?** Use **Managed Google Play** (private organisation app) or the
> **Internal testing** track (up to 100 invited staff emails, no public listing). The declarations
> below also cover a standard Production release.

## 1. One-Time Setup

1. **Google Play Console organisation account** for *Betterway Mortgage Broker L.L.C* (Dubai DET Licence `1193921`, DUL `CC5804`).
2. **Upload keystore** (never commit `.jks` files):

   ```bash
   keytool -genkeypair -v -keystore betterway-inside-upload.jks -alias betterway-inside -keyalg RSA -keysize 4096 -validity 10000
   ```

   Configure CI secrets: `INSIDE_ANDROID_KEYSTORE_BASE64`, `INSIDE_ANDROID_KEYSTORE_PASSWORD`,
   `INSIDE_ANDROID_KEY_ALIAS` (`betterway-inside`), `INSIDE_ANDROID_KEY_PASSWORD`. Keep **Play App Signing** enabled.
3. **Firebase Cloud Messaging (optional backup).** Betterway Inside maintains its own always-on foreground
   SSE connection (`BwLiveService`) and works without Firebase. Adding `google-services.json` (via
   `GOOGLE_SERVICES_JSON`) and `FCM_SERVICE_ACCOUNT_JSON` on `os.betterwaymortgages.ae` provides a
   deduplicated fallback when aggressive OEM battery savers pause background sockets.

## 2. Build the Release

Run the Android workflow or build locally with JDK 17 / Android SDK 36 (`minSdkVersion 26`, `targetSdkVersion 36`):

```bash
cd mobile-inside
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease bundleRelease
```

Raise `android.versionCode` in `mobile-inside/app.json` by 1 for every Google Play upload.

## 3. Store Listing

| Field | Value |
| :--- | :--- |
| App name | Betterway Inside |
| Short description (<= 80 chars) | Team chat, voice and video calls, Client Vault and Advisor Desk for Betterway. |
| Category | Business (or Communication) |
| Contact email | info@betterwaymortgages.ae |
| Phone | +971 55 155 4680 |
| Website | https://betterwaymortgages.ae |
| Privacy policy | https://os.betterwaymortgages.ae/privacy |
| Terms and copyright | https://os.betterwaymortgages.ae/legal |

**Full description**

```
Betterway Inside is the internal staff messenger, calling suite, and mobile Advisor Desk of Betterway Mortgage Broker L.L.C, Dubai (DET Licence 1193921 · DUL CC5804). Sign in with your Betterway OS corporate account.

• Team chat: 1:1 and group channels with real-time delivery, replies, reactions, and quick reply from Android notifications.
• Calls: voice and video calls with colleagues (full-screen ringing on the lock screen), and a record of client calls placed from your phone.
• Protected Client Vault: access assigned mortgage leads with screenshots blocked, masked call, WhatsApp and SMS records, and structured follow-up remarks.
• Advisor Desk: track daily UAE mortgage cases, bank logins, property valuations, NOC/trustee milestones, and contacts on the 12-stage mortgage pipeline.
• Mortgage Academy: CBUAE DBR/LTV rules, sales mastery lessons, and certification quizzes.

Accounts are provisioned internally by Betterway Mortgage Broker L.L.C management. Role-based access applies to all workspaces.
```

**Graphics (`mobile-inside/store/`):**

| Asset | File |
| :--- | :--- |
| App icon 512 × 512 | `store/icon-512.png` |
| Feature graphic 1024 × 500 | `store/feature-graphic-1024x500.png` |
| Phone screenshots (1080 × 1920) | Capture on a test staff account using synthetic data only (never real client PII). |

## 4. App Content

| Section | Declaration |
| :--- | :--- |
| Privacy policy | https://os.betterwaymortgages.ae/privacy |
| Ads | No ads |
| App access | Restricted to internal staff; provide Play reviewers a dedicated sandbox account with synthetic data only. |
| Content rating | Communication / Business: no violence, gambling, or public UGC. Staff-only authenticated interaction. |
| Target audience | 18 and over only |
| Financial features | Internal mortgage brokerage workflow tool for licensed advisors (no consumer lending/payments inside app). |
| Account deletion | https://os.betterwaymortgages.ae/privacy#delete |

## 5. Data Safety

All traffic is encrypted in transit over HTTPS/TLS to `os.betterwaymortgages.ae`. Data is never sold
or shared for advertising.

| Data type | Collected | Optional | Purpose |
| :--- | :--- | :--- | :--- |
| Name & corporate email | Yes | Required | Account management, App functionality |
| User IDs & role permissions | Yes | Required | Account management, Security |
| Client contact logs & vault refs | Yes | Required | App functionality (masked by default) |
| Internal chat messages | Yes | Required | App functionality |
| Photos (own profile photo) | Yes | Optional | App functionality: shown next to the name |
| Audio/video streams (LiveKit) | Transient only | Optional | Live calling (not stored) |
| Device contacts | No | — | Not accessed |
| Location | No | — | Never requested by Betterway Inside |
| Device notification token | Yes | Optional | Push delivery & live-ack deduplication |

## 6. Android Permission Declarations

| Permission | Justification |
| :--- | :--- |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Persistent real-time staff messenger SSE connection (`BwLiveService`) so urgent mortgage underwriting messages and incoming team calls arrive instantly even when OEM battery managers delay FCM. Displays an ongoing silent status notification and stops immediately on sign-out. |
| `FOREGROUND_SERVICE_MICROPHONE` | Maintains microphone capture during active LiveKit voice/video calls if the advisor switches apps. Active only while a call is connected. |
| `USE_FULL_SCREEN_INTENT` | Calling app behavior: renders incoming team calls full screen over the lock screen (`IncomingCallActivity`) with Answer and Decline actions. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Real-time enterprise messenger requiring uninterrupted SSE delivery on aggressive battery-saving Android devices. Requested once with plain explanation; falls back cleanly to system battery settings if declined. |
| `RECORD_AUDIO`, `CAMERA` | LiveKit voice and video calls between staff members. Requested at runtime when joining a call. `CAMERA` also takes the person's own profile photo, when they choose *Take a photo*. |
| `BLUETOOTH_CONNECT`, `MODIFY_AUDIO_SETTINGS` | Lets a call use the speaker or a Bluetooth headset. |
| `RECEIVE_BOOT_COMPLETED` | Automatically restores the live messenger service after device reboot if an authenticated staff session exists. |

## 7. Pre-Release Verification

```bash
cd mobile-inside && npm run typecheck && npm test
```

Verify on Android 12–16 devices: sign in, locked-screen incoming call, inline notification reply,
`FLAG_SECURE` blocking screenshots on the Vault tab, Advisor Desk entry creation, and sign-out cleanup.

## 8. Automatic Upload to Internal Testing

`.github/workflows/inside-native-build.yml` (job `play-internal`) uploads each signed `main` build's AAB to the
**Internal testing** track. The job is skipped with a warning until the secret below exists.

One-time setup, in this order:

1. **Create the app** in Play Console (`com.betterwaymortgages.inside`). Google's API cannot create an app.
2. **App signing:** choose *Use a different key* / *Export and upload a key from Java keystore* and upload the
   existing `INSIDE_ANDROID_KEYSTORE` key, so Play keeps signing with the same certificate as the sideloaded APK.
   With a Google-generated key, staff must uninstall the sideloaded app before installing from Play.
3. **Upload the first AAB by hand** (*Testing → Internal testing → Create release*), using
   `Betterway-Inside-Android-v<version>.aab` from the `inside-latest` GitHub release. Google requires a manual first upload.
4. **Add testers:** create an email list of staff Google accounts and copy the opt-in link to them.
5. **Service account:** in Google Cloud, create a service account and a JSON key; in Play Console
   *Users and permissions*, invite its email with *Release to testing tracks* for this app.
6. **GitHub:** add secret `PLAY_SERVICE_ACCOUNT_JSON` (the whole JSON key). While the app is still a draft in
   Play Console, also set repository variable `PLAY_RELEASE_STATUS=draft`; remove it after the first rollout.

Every later upload needs a higher `android.versionCode` in `mobile-inside/app.json` (and `APP_BUILD` in the workflow).
