# Launching Betterway on Google Play (and iPhone via Safari)

The app talks to `https://os.betterwaymortgages.ae` (`app.json` → `extra.apiBaseUrl`), and no other server: it is the only host built into the app (`mobile/src/lib/server-trust.ts`), and the sign-in screen has no server switch. Make sure that domain serves the live OS (see `docs/AWS_CLOUDFLARE_DEPLOYMENT.md`) before release. Calls run on your own
LiveKit server and ring like a normal phone call (the system call screen on Android, even with the app closed).

Do these in order. Steps 1–3 are one-time.

## 1. Call server (LiveKit, self-hosted)

Needs a Linux server with a public IP (2 vCPU / 4 GB handles a few dozen people in calls) and Docker.

1. Point two DNS A records at the server, for example `calls.betterwaymortgages.ae` and `turn.betterwaymortgages.ae`.
2. Open ports: `80/tcp`, `443/tcp`, `7881/tcp`, `3478/udp`, `50000-60000/udp`.
3. Copy `deploy/livekit` to the server and run:
   ```bash
   ./setup.sh calls.betterwaymortgages.ae turn.betterwaymortgages.ae
   docker compose up -d
   ```
4. Put the three printed values (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) in the OS's runtime secret
   (AWS Secrets Manager `betterway-os/production`), then run the deploy workflow again.

Without these, the app says "Calls are not set up" instead of connecting.

## 2. Native ring and push (Firebase)

**Android (Firebase):**
1. Firebase console → add an Android app with package `com.betterwaymortgages.os` → download `google-services.json`.
2. Upload it to EAS as a **file** environment variable named `GOOGLE_SERVICES_JSON` (`eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json --environment production`).
3. Firebase → Project settings → Service accounts → generate a private key. Put the whole JSON in the OS's production environment as `FCM_SERVICE_ACCOUNT_JSON`.
4. Upload the same service-account key to EAS for Expo push: `eas credentials` → Android → FCM V1.

Phones without the native ring (older app version, or the keys above missing) still get the high-priority call notification.

## 3. Store accounts

- Google Play: app with package `com.betterwaymortgages.os`. In the Play Console declaration for
  `USE_FULL_SCREEN_INTENT`, choose "calling" (the app shows incoming calls).

## 4. Build and submit

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile production
npx eas-cli@latest submit --platform android --profile production
```

`--profile preview` gives an installable Android APK for testing first.

## Test before you submit (two real phones)

- 1:1 voice and video call, app open, app in background, app fully closed, phone locked.
- Decline from the lock screen; caller hangs up while it rings (the ring must stop).
- Group call from a desk, a "New call" with 3+ people, and "Add" during a 1:1 call.
- One phone on mobile data and one on office Wi-Fi (checks the TURN relay).

## iPhone (no App Store)

There is no iPhone app to submit. iPhone and iPad users open `https://os.betterwaymortgages.ae/app` in **Safari**, tap
**Share → Add to Home Screen**, and open the Betterway icon: it runs full-screen with the same screens as Android.
Allow notifications when asked (iOS 16.4 or newer). Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
`VAPID_SUBJECT` on the OS server so those notifications can be sent (see `.env.example`).
