# Google Play: listing and declarations (Betterway Mortgages)

Everything the Play Console asks for, ready to paste. App id `com.betterwaymortgages.os`, build `.aab` from the
`mobile-latest` GitHub release (signed with the upload key, see `LAUNCH.md`).

## Store listing

| Field | Value |
|---|---|
| App name (30) | Betterway Mortgages |
| Short description (80) | Betterway staff app: cases, tasks, check-in, team chat and calls. |
| Category | Business |
| Contact email | the office admin mailbox shown on betterwaymortgages.ae |
| Privacy policy URL | `https://betterwaymortgages.ae/privacy-and-cbuae-disclosure` (must be live before submit) |
| Account deletion URL | `https://betterwaymortgages.ae/privacy-and-cbuae-disclosure` (state that the office admin deletes staff accounts on request) |

**Full description (4000):**
Betterway Mortgages is the staff app of Betterway Mortgages LLC, a licensed mortgage broker in Dubai. It is for
employees and approved partners only: you need a work account to sign in.

- Today and Command screens: your cases, tasks, approvals and deadlines
- 12-step pipeline from enquiry to client care
- Check in at the office by scanning the reception QR code, with location confirmation
- Daily close and field visits with GPS and an SOS button
- Team chat and voice or video calls, with call and message alerts even when the app is closed
- Mortgage calculators built on UAE Central Bank rules, document scan to PDF, letters and reports
- Face ID or fingerprint to unlock the app and confirm owner approvals

## Graphics to upload

| Asset | Size | Source |
|---|---|---|
| App icon | 512 × 512 PNG | `assets/icon.png` |
| Feature graphic | 1024 × 500 | navy `#070e1a` background, logo centred (export from `public/brand/betterway-logo-horizontal-dark-transparent.svg`) |
| Phone screenshots | at least 2, 16:9 or 9:16, 1080 × 1920 | Today, Tasks, Pipeline, Inbox, a call (use the demo account) |
| 7" / 10" tablet screenshots | optional | the same screens |

## Content rating questionnaire

Category *Reference, news or educational* does not fit; choose **Utility, productivity, communication or other**.
Answer **No** to violence, sexual content, profanity, gambling, drugs and user-generated public content.
User-to-user messaging exists but only between signed-in staff: answer *Yes, users can communicate*, and
*No* to sharing location with other users publicly. Expected rating: Everyone / PEGI 3.

## Target audience and content

Adults (18+) only. Not designed for children. Contains no ads.

## Data safety form

| Data type | Collected | Shared | Purpose | Required |
|---|---|---|---|---|
| Name, email, phone | Yes | No | Account, app functionality | Yes |
| Precise location | Yes | No | Office check-in, field visits, SOS | Optional (check-in needs it) |
| Photos / files | Yes | No | Case documents the user attaches | Optional |
| Audio (voice messages, calls) | Yes | No | Messaging and calls | Optional |
| Messages | Yes | No | Team chat | Yes |
| Device or other IDs (push token) | Yes | No | Notifications and call ring | Yes |
| Financial info (case figures entered by staff) | Yes | No | Mortgage case management | Yes |

Data is encrypted in transit (HTTPS). Users can request deletion through the office admin. No data is sold.

## Permission declarations (Play Console → App content)

| Permission | Why | Declaration |
|---|---|---|
| `USE_FULL_SCREEN_INTENT` | Show the incoming-call screen over the lock screen | Core use: calling. Choose "calling" |
| `ACCESS_BACKGROUND_LOCATION` | Remind staff to check in on arrival and to close the day on leaving the office (geofence) | Needs the **background location** form: describe the geofence reminder and attach a 30-second video showing the reminder. If Play rejects it, remove this permission and the `isAndroidBackgroundLocationEnabled` flag in `app.json`; check-in still works with the QR code |
| `FOREGROUND_SERVICE_PHONE_CALL`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_CAMERA`, `MANAGE_OWN_CALLS` | Keep an active call alive and routed | Core use: calling |
| `RECORD_AUDIO`, `CAMERA` | Voice messages, calls, QR scan | Runtime prompts shown when first used |
| `USE_BIOMETRIC` | Unlock and confirm approvals | none |
| `POST_NOTIFICATIONS` | Message, call and approval alerts | Runtime prompt (Android 13+) |

## Release checklist

1. `ANDROID_KEYSTORE_*` secrets and repository variable `BW_REQUIRE_RELEASE_SIGNING=true` set (otherwise CI signs with the debug key, which Play rejects).
2. `GOOGLE_SERVICES_JSON` (Firebase) uploaded to EAS or the build, and `FCM_SERVICE_ACCOUNT_JSON` set on the OS server: without them there are no closed-app alerts or call ring.
3. Raise `android.versionCode` in `mobile/app.json` for every upload.
4. Create the app in Play Console, enrol in **Play App Signing**, upload the `.aab` to **Internal testing**, add testers, then promote to Production.
5. Run the two-phone test list at the end of `LAUNCH.md`.
