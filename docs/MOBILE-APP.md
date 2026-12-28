# Betterway OS v5 Mobile Apps (Dual Native Android + iOS Safari PWA)

Betterway Mortgages distributes two dedicated native Android apps built on **Expo SDK 58 + React Native 0.88.1** alongside a zero-store **iPhone / iPad Safari PWA**. Both native Android apps lock strictly to `https://os.betterwaymortgages.ae` (`src/lib/server-trust.ts`), apply the Sovereign DIFC light palette (`#F1EFE9` / `#FFFFFF` / `#070E1A` / `#0E6954` / `#D7B158`), and require `minSdkVersion 26` / `targetSdkVersion 36`.

| Platform / App | Package ID & Version | Workflow & Portal | Core Purpose |
|---|---|---|---|
| **Betterway OS** (`mobile-native/`) | `com.betterwaymortgages.os` · v`4.16.0` (`versionCode: 69`) | `.github/workflows/mobile-android.yml` (`mobile-latest`, `/get-app`) | Full brokerage operations: Home / Today, My Team with activity records and reports to the Owners, Enquiries, Attendance, Pay Salaries, Case Groups, Expenses, business card, button guide, 2-of-2 Biometric Owner Approvals, Cases in 12 steps, Advisor Desk, Eligibility, Proposal Studio & Mortgage Calculator, 12 CBUAE Calculators, Letters, Templates & Scan-to-PDF, Reception QR Check-in, Field Duty GPS/SOS, Mortgage Academy |
| **Betterway Inside** (`mobile-inside/`) | `com.betterwaymortgages.inside` · v`1.4.0` (`versionCode: 16`) | `.github/workflows/inside-native-build.yml` (`inside-latest`, `/get-inside`) | Always-on messenger & dialer: Kotlin `BwLiveService` foreground SSE + live-ack, LiveKit voice/video calling (`IncomingCallActivity`), client calls through the phone's own dialler with a call record, client WhatsApp messages written here and sent from WhatsApp, masked Client Vault with `FLAG_SECURE`, Advisor Desk, Mortgage Academy |
| **iPhone / iPad PWA** | Safari → `https://os.betterwaymortgages.ae` → **Add to Home Screen** | Served directly from `public/manifest.webmanifest` & `public/inside-manifest.webmanifest` | Instant web-pushed mobile workspace with zero App Store binary |

---

## 1. Betterway OS (`mobile-native/` — `com.betterwaymortgages.os`)

- **Bottom Bar by Role (`src/app/(app)/(tabs)/_layout.tsx`):** four tabs with a round *Scan and tools* button in the middle (office check-in, scan to PDF, quick mortgage quote, add a lead).
  - **Co-Owner (`OWNER`):** `Home` · `Cases` · `Approvals` · `Team`
  - **Management (`TEAM_MANAGER`, `OPERATIONS_MANAGER`, `OFFICE_ADMIN`):** `Today` · `Cases` · `Tasks` · `Team`
  - **Advisor / Staff (`ADVISOR`, `HR_MANAGER`, `IT_MARKETING`):** `Today` · `Cases` · `Tasks` · `Me`
  - A tab is left out when the role may not open it.
  - *Note:* Team Inbox is hidden in `mobile-native/` because messaging and calling live in **Betterway Inside** (`betterwayinside://`).
- **Home (`src/app/(app)/(tabs)/index.tsx`, parts in `src/components/home-parts.tsx`), top to bottom.** Short on purpose: what is needed every day is on it, everything else is one press away under *All pages*.
  - **Top:** the date, a greeting, the bell with the number of unread notifications, a search field and a button to *All pages*.
  - **Update line:** never, unless an Owner stopped an old build (see *Update Detection*).
  - **What to do next:** one green card. The first thing that is true wins: an approval to decide (Owners), check-in, an enquiry that waits for an answer, follow-ups that are due, a task that is late or due today, the plan for the next working day.
  - **Three numbers of today:** Owners see new leads, open cases and people in the office. People who lead a team see their open tasks, the team in the office and follow-ups that are due; everyone else sees calls in place of the team. Each number opens its list.
  - **Eight shortcuts by role (`src/lib/shortcuts.ts`):** the list `FIRST` says which eight and in which order. A shortcut a person may not open is replaced by the next one. The others are at the top of *All pages* (`desks.tsx`).
    - *Check in* shows a dot on a working day before check-in, *Enquiries* the number waiting, *Inside* the number of unread messages.
    - The Inside tile uses the Inside app icon (`assets/brand/inside-icon.png`) and opens the Inside app (`betterwayinside://`), or `/get-inside` if Inside is not installed (`src/lib/inside.ts`).
  - **The company today (Owners):** urgent and late tasks, the commission expected from banks, people out on visits, and the team with who is in and what is open.
  - **My day (`src/components/staff-day-home.tsx`, `GET /api/v1/my-day`):** one line for each area with what stands there now, and a red mark only when something is late. A press opens the page; *Tasks*, *Coming up*, *Team* and *Office* open under their line.
    - **Tasks:** up to three tasks to me, *All my tasks* and *Give a task* (`new-task.tsx`, people from `GET /api/v1/tasks/assignees`: never an Owner, never anyone senior).
    - **Leads and cases (`my-cases.tsx`, `case-file/[id].tsx`, `enquiry/[id].tsx`):** the person's own case files and leads only; managers see the cases they manage. *Add a lead* (`new-lead.tsx`) is on that page and behind the round button: client details, contact, source, employment and income, liabilities, property, co-borrower, with a required checklist and a live DBR card.
    - **Work done today (`day-log.tsx`):** calls, visits, meetings, bank, documents and follow-ups, with how much of today's plan is done. *Quick count* adds a number of calls or visits at once; *Many lines* saves several lines in one go.
    - **Next-day plan (`day-plan.tsx`):** the next working day's plan, and missed items that need a reason.
    - **Follow-ups (`follow-ups.tsx`):** late, today, later and no date.
    - **Bank applications (`bank-logins.tsx`):** how many are with banks now and how many cases are not sent yet.
    - **Team today (`team-day.tsx`):** for people who lead a team, juniors only.
  - **Office:** home board, notes and alarms, invoices, commissions and warnings.
- **My team (`my-team.tsx`, `GET /api/v1/my-team`):** shown once the person's position sits in a team in *Positions*. The team leader's position sees each position's attendance, work logged, plan against work done and a team updates feed, and can open each member's day. Members see the same team without teammates' client phone numbers or private notes. Vacant positions show as *Vacant*.
- **Leave and HR papers (`hr/leave.tsx`, `hr/new-leave.tsx`, `hr/documents.tsx`, `/api/hr-desk`):** request leave and open your own certificates and slips. HR, Office Admin and Owners approve or refuse in the notification pop-up or on the screen, and issue salary certificates and commission slips.
- **My Team in full (`person/[id].tsx`, `staff-report.tsx`, `staff-reports/`, `team-builder.tsx`, `team-leads.tsx`):** press a person to see their sign-ins, attendance, calls, follow-ups, leads, cases, visits, tasks, daily work and plans, for a day or a period. A manager reports to the Owners from there; the Owners decide on the same screen. Owners, HR and Office Admin make a team in one go; a person can be in several teams and lead some of them. Managers see every lead and number given to their people.
- **Follow up staff (`staff-follow-up.tsx`, `staff-question/[id].tsx`, `src/server/routes/staff-follow-up.ts`):** open cases, leads and tasks of each person and what is late: HR for everyone except the Owners and the Office Admin, managers for their team. A question stays open until the person answers it.
- **Calling and leads for everyone (`call-sheet/`, `my-cases.tsx`, `enquiries/`, `assign-work.tsx`, `components/give-to.tsx`, `/api/v1/assign-work`):** each person in every department has the numbers, leads and enquiries given to them. *Make it a lead* turns a number into a lead and opens it. Owners, HR and Office Admin give work to anyone or themselves, managers to their own people, one at a time on the record or many at once under *Assign work*. Every call and message starts through the server, which checks the calling hours, the do-not-call mark and the call limits.
- **Case groups (`case-groups.tsx`, `case-group/[id].tsx`, `/api/v1/case-groups`):** one group for one case with its people, updates and follow-ups. *Group* on a case opens it, or starts one. A follow-up is an ordinary task, so it is also under *Tasks*.
- **Pay salaries (`pay-salaries.tsx`, `/api/v1/salaries`):** check, approve and mark as paid for HR and the Owners, with the same figures as in the OS. The bank's salary file (WPS) can be downloaded here too.
- **Enquiries (`enquiries/index.tsx`, `enquiries/[id].tsx`):** the same inbox as the OS: website, live chat, Hub, partners and clients, with the waiting time. Answer, add a private note, give it to a colleague or turn it into a lead. A new one shows as a pop-up and a phone notification, and again after one hour without an answer.
- **Check in (`check-in.tsx`, `components/live-photo.tsx`, `lib/check-in.ts`):** on the office internet one button, *Check in*, without a photo. Anywhere else a live photo with the hand sign the server asks for, then *I am at the office*, *Scan the reception code* or *Outside the office*. It also says whether the phone is on a Wi-Fi and which address the router gave it, a hint the server uses to learn a new internet address of the office. The app only sends: what counts is decided in `src/server/domain/check-in.ts`. The phone gets its own key with the first check-in and keeps it in the secure storage; it is sent as `X-BW-Phone`. Android also reports whether the location is invented.
- **Bank and client visits (`field-duty.tsx`, `components/visit-parts.tsx`):** start with the place, arrive with a live photo, finish with the result. A point is sent every two minutes while the app is open. SOS works without a visit and without a location.
- **Check-ins to approve (`check-ins.tsx`, `GET /api/v1/attendance/approvals`):** for leaders, HR, the Office Admin and the Owners: photo, place and reasons, approve or do not accept, visits, and the office internet.
- **Attendance, expenses and card (`attendance-sheet.tsx`, `expenses.tsx`, `new-expense.tsx`, `digital-card.tsx`):** the month's attendance (own, team or everyone, by role), expenses with a photo of the receipt and their approval and payment, and the person's business card, badge, banner, posts and signature to share. *Edit details and photo* changes number and photo (`components/edit-card.tsx`). *Edit* under a design changes its words, picture and what is shown (`components/design-editor.tsx`), saved on the server for the web, both apps and the printer.
- **Profile photo (`photo.tsx`, `components/editable-avatar.tsx`):** press the photo under *Me*, or on a colleague for HR, the Office Admin and the Owners. In Betterway Inside press it under *You* (`components/photo-sheet.tsx`). The app sends the whole photo to `POST /api/v1/staff-photo/:user?square=1`; the server cuts the square and removes place and time from the file.
- **Button guide (`guide.tsx`):** the same explanations as in the OS, searchable, from the exact copy of `src/shared/guide/` in `src/lib/shared/guide/` (checked by `tests/button-guide.ts`).
- **All pages (`desks.tsx`, `records/[entity]/*`, `src/server/routes/desks.ts`):** `GET /api/v1/desks` returns the person's own OS sidebar: the same folders and desks, from the same fixed access rules, without what is hidden under Change the Layout. The app keeps no list of its own.
  - A desk opens its app screen if it has one, or a list of its records with search, detail and form built from the OS field list (`GET /api/v1/desks/:entity`, then the usual `/api/e/:entity`). `src/lib/desks.ts` holds that mapping.
  - Desks made for a large screen (Website, Letters & Templates, Bank Statement Matching, settings and similar) open the OS in the phone's browser, and say so.
- **One set of office records (`src/server/routes/office-records.ts`):** notes, warnings, tax invoices and case commissions in the app are the OS records. Records saved by older app versions were moved over once. Payouts to outside agents have no mortgage case; both sides read and write one shared list, shown in the OS under Commissions.
- **Live updates:** After any saved change the server sends `event: data` with the changed areas (`src/shared/live-areas.ts`) on `GET /api/inside/stream` for the app and `GET /api/notifications/stream` for the OS (`src/server/lib/live-data.ts`). `*` means an Owner decision was carried out, so every open screen refetches.
  - Pings are grouped every 0.7 s and carry no record data. Only staff receive them; partners and external collaborators do not. A ping still waiting when the server shuts down is dropped.
  - Screens that name their `areas` in `useApi` (app) or `useLiveReload` (OS) refetch at once while they are open. A form being filled in is never overwritten. Polling stays as a fallback.
- **Calls (`call-sheet/index.tsx`, `call-sheet/[id].tsx`):** the numbers assigned to this person (*Not called*, *Call back*, *All*), with one tap to call or open WhatsApp. *Report* saves the result, what was said and when to call again through `POST /api/v1/cold-calling/:id/log-call`, shows every earlier report and the other columns of the uploaded file, and can go straight to the next number. The notification of new numbers opens that list. Uploading and assigning lists (`/calling-lists`) opens in the browser.
- **Files on every record (`src/components/record-files.tsx`, `src/lib/file-open.ts`):** task, enquiry, mortgage case, case file and Owner approval screens have a *Files* section. Tapping a task row opens `task/[id].tsx`, where its files are.
  - **See:** each file shows its type (PDF, Word, Excel, photo...), size and who added it. Photos open full screen in the app (`file-view.tsx`; tap to zoom). Other files download with the session and open in the phone's own viewer: an Android `VIEW` intent (`expo-intent-launcher`) with the share sheet as fallback, the share sheet on iOS, a new tab on the web.
  - **Add:** Camera, Photos (`expo-image-picker`) or Document; several at once, up to 25 MB each. Web pages, SVG, scripts and installers are refused.
  - **Case files:** each checklist document is a row: tap an uploaded one to open it, tap a missing one ("Tap to add") to upload it, long-press to replace it. Other files sit under *Other files*.
  - **Remove:** long-press or ⋯; only the person who added the file, or an Owner.
  - **Server (`src/server/routes/record-files.ts`):** `GET /api/v1/files?type=&id=` lists, `POST /api/v1/files` (multipart: `type`, `id`, optional `category`, then the file) adds, `GET /api/v1/files/:id` opens inline in its own format, `DELETE /api/v1/files/:id` removes. Only people who can open the record can see or add its files: tasks for the assignee, the creator and leaders; enquiries and cases as on their screens; approvals for the Owners. Anyone else gets "not found". `GET /api/v1/tasks` adds `attachmentCount`, and `GET /api/v1/tasks/:id` returns one task.
- **App icons:** Both apps use the Betterway brand kit marks: the "b with house" for OS and the calling mark for Inside. `scripts/build-app-icons.mjs` renders every launcher, adaptive, splash, notification and web icon from `mobile-native/assets/brand/kit/`.
- **Byte-Identical Mortgage Math (`src/lib/shared/`):** `types.ts`, `cbuae-math.ts`, `uae-calculators.ts`, `banks.ts`, `workflow.ts`, and `desk.ts` remain byte-for-byte identical to `src/shared/mortgage/` (enforced in CI by `tests/mobile-native-parity.ts`).
- **Update Detection:** Sends `X-BW-Client: native` and `X-BW-App-Build` (the Android `versionCode`, 69 in 4.16.0), and asks `GET /api/v1/mobile/update-status`. **Nobody is pushed to update:** `needsUpdate` is false unless the build is older than `BW_MOBILE_MIN_BUILD` (not set), so also versions installed long ago show no message. `newerFile` only changes the label on the Apps screen. The other source is `/api/v1/public/mobile-release` (Apps screen). Both give the same latest version, and the download link is always `https://os.betterwaymortgages.ae/api/public/app/apk` (section 3). The text of the update message is in `src/shared/app-release-notes.ts`, one for each version: **write it when you change the version number.** `tests/batch-d-social-and-apps.ts` fails if it is missing.
- **Small updates** arrive without any message (section 3). A newer app file is only named on the Apps screen.
- **Demo account (`demo.tsx`, `src/components/demo-bar.tsx`, `src/lib/demo.ts`):** signed in with the demo e-mail, the app shows a line under every page with the person one is, the scenarios and the steps. The same in Betterway Inside.
- **Legal pages:** *Privacy policy* and *Terms and copyright* open from the *Me* screen.
- **Store Checklist:** See [`mobile-native/LAUNCH.md`](../mobile-native/LAUNCH.md).

---

## 2. Betterway Inside (`mobile-inside/` — `com.betterwaymortgages.inside`)

- **Native Kotlin `BwLive` Module (`mobile-inside/modules/bw-live/`):**
  - `BwLiveService.kt`: maintains a persistent foreground SSE connection to `GET /api/inside/stream`, posts `POST /api/inside/live-ack` so FCM alerts never duplicate active notifications, and survives device reboot (`BwBootReceiver`).
  - `BwLiveModule.kt`: exposes ref-counted `acquireScreenSecure()`, `releaseScreenSecure()`, and `resetScreenSecure()` to toggle Android `WindowManager.LayoutParams.FLAG_SECURE` across all Client Vault and lead assignment screens.
  - `IncomingCallActivity.kt`: lock-screen ringing UI forwarding `video`, `group`, `title`, and `roomName` parameters cleanly into LiveKit call rooms.
  - `BwLiveNotifier.kt` / `BwLiveReceiver.kt`: grouped notifications with inline **Reply** and **Mark as read**.
- **Client calls and messages:** no phone or WhatsApp service is connected on the server. *Call* opens the phone's dialler, *WhatsApp* opens WhatsApp with the text ready to send, and both are kept in the record.
- **Update check:** `GET /api/inside/update-status`, with the same rule (`BW_INSIDE_MIN_BUILD`, not set); the download link is always `https://os.betterwaymortgages.ae/api/public/inside/apk`.
- **Privacy Policy & Store Checklist:** Both apps link to the privacy policy and the terms. The policy is served at `https://os.betterwaymortgages.ae/privacy` (`public/privacy.html`). Play Store declarations live in [`mobile-inside/PLAY-STORE.md`](../mobile-inside/PLAY-STORE.md).

---

## 3. Building & Signing in CI

1. **Betterway OS (`mobile-android.yml`):** Runs on `CI` completion on `main`, matching branch pushes, or `workflow_dispatch`. Uses `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, and optional `GOOGLE_SERVICES_JSON_BASE64`. Publishes the `mobile-latest` release, sends the app file to `PUT /api/v1/public/mobile-release/file` and announces it with `POST /api/v1/public/mobile-release`.
2. **Betterway Inside (`inside-native-build.yml`):** Builds `mobile-inside/` APK + Play Store AAB with Gradle, publishes the `inside-latest` release, and sends the file and the announcement to `/api/v1/public/inside-release` in the same way.
3. **Handing the app out:** The server checks the signature (`BW_CMS_REVALIDATE_SECRET`, or `BW_INTAKE_HMAC_SECRET`) and the file's checksum, keeps the file in the company's private storage and serves it from `/get-app` and `/get-inside`. If a build could not send its file, the server fetches it from the release store once; when the repository is private this needs `BW_GITHUB_TOKEN`. Phones never see the release store.
4. **Small updates (`publish-update` job, `scripts/publish-app-update.mjs`):** after a change on `main` the build sends the app to the server as a small update. If nothing in the app changed, the server ignores it. The phones ask `GET /api/v1/public/app-updates/mobile` (or `/inside`) when they open and every 15 minutes, download only changed files and use them at the next start, or when the person comes back after ten minutes. Never with text half written, in a call or while a page opens from a notification.
   - **Native parts:** the build makes a fingerprint of everything in the app that is not JavaScript (`fingerprint.config.js`) and stores it as `BW_RUNTIME_VERSION`. A phone gets only updates made for its own native parts.
   - **A new app file** is built only when that fingerprint changed, and only then are people asked to install one. A new permission, native package, icon or Expo version changes it. Text, screens and calculations do not.
   - **Only Firebase or signing changed:** the fingerprint does not see secrets. Run the workflow by hand (*Run workflow*), and set `BW_MOBILE_MIN_BUILD` on the server if everyone must install the new Betterway OS file.
   - **Signature:** `BW_APP_UPDATE_SECRET`, or the release secret when it is not set. The server keeps the last two updates for each of the last four sets of native parts.
   - **Undo a bad update:** undo the change on `main`. The next build sends the earlier code as a new update.
5. **New version:** raise `version` and `android.versionCode` in the app's `app.json`, and `APP_VERSION` and `APP_BUILD` in its workflow, together.

Local verification from repository root:

```bash
npx tsx tests/mobile-native-parity.ts
npx tsx tests/mobile-inside-parity.ts
```
