# Betterway OS v5: Operations Runbook

For the **IT & Marketing**, **Office Admin** and **Co-Owner** roles. The live system runs on Google Cloud Run behind Cloudflare; how it is built is in [DEPLOY-CLOUDRUN.md](DEPLOY-CLOUDRUN.md). Commands for the two other setups are in section 8.

---

## 1. Updating the System

1. Merge the finished change into `main`.
2. `CI` runs on GitHub (*Actions*). When it passes, **Deploy to Google Cloud Run** starts by itself.
3. The deploy ends with a check of `https://os.betterwaymortgages.ae/api/health`. A red run means that the check failed: look at the logs (section 2), and go back to the last good version if needed ([DEPLOY-CLOUDRUN.md](DEPLOY-CLOUDRUN.md), section 1).

Database changes run by themselves when the new version starts (`src/server/schema.ts`). They only add; going back to an older version does not undo them.

**Nobody has to do anything for small changes.** The web app, iPhone included, loads the new version by itself. The Android apps fetch it at the next start. People are asked to install a new app file only when its native parts changed ([MOBILE-APP.md](MOBILE-APP.md), section 3).

**Phone apps** are built after `CI` passes on `main` (Betterway OS) and when `mobile-inside/` changes (Betterway Inside). See section 7.

---

## 2. Health and Logs

```bash
curl -fsS https://os.betterwaymortgages.ae/api/health
```

- `"ok":true` and `"status":"operational"`: the server and its database answer. `"degraded"`: the server runs but cannot reach the database.
- Signed in as an Owner or the IT role, the same address also shows the version, `"db":"postgres"` and `"originLocked":true`.
- **Server logs:** Google Cloud console → *Cloud Run → betterway-os → Logs*.
- **Cloudflare logs:** Cloudflare dashboard → *Workers & Pages → betterway-os-edge* (every request) or *betterway-os-cron* (rate updates).
- **Who did what in the system:** *Settings › Change History*.

---

## 3. Changing Secrets

1. Create the new value: `openssl rand -hex 32`.
2. Google Cloud console → *Secret Manager*: add a new version. Then *Cloud Run → betterway-os → Edit and deploy new revision*, so the server reads it.
3. Change it in the same hour everywhere else it is used:

| Secret | Also change it in |
|---|---|
| `CRON_SECRET` | Cloudflare Worker `betterway-os-cron` |
| `BW_CLOUDFLARE_EDGE_SECRET` | Cloudflare Worker `betterway-os-edge` (the system is closed until both match) |
| `BW_INTAKE_HMAC_SECRET` | The public website |
| `BW_CMS_REVALIDATE_SECRET` | GitHub repository secrets (app builds) |
| `BW_APP_UPDATE_SECRET` (optional) | GitHub repository secrets. Set both sides, or neither: small app updates stop while they differ |
| `BW_HIKVISION_HMAC_SECRET` | The door relay on the reception PC |
| `BW_BANK_MAIL_WEBHOOK_SECRET` | The mail rule that forwards bank replies |
| `BW_SESSION_SECRET`, `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET` | Nowhere. Clients and partners must sign in again |

**Do not change `APP_SECRET` like this.** It encrypts the connection passwords saved under *Settings › Integrations*, and staff sessions depend on it. If it must change, everyone signs in again and every saved connection password has to be typed in again.

---

## 4. Staff Accounts and Passwords

Only an **Owner** can create a staff account, change a role, switch an account off or set a new password. Office Admin can open the list but not change it.

- **Someone forgot their password:** *Forgot password* on the sign-in page sends a link that works for 30 minutes. This needs outgoing email: the `SMTP_*` variables on the server (there is no screen for them). Without it, the page tells the person to ask an Owner, who sets a new one.
- **An Owner sets a new password:** *Settings › Staff Accounts* → the person → new password. It is temporary: the person must choose their own at the next sign-in, and all their open sessions end at once.
- **Someone leaves:** switch the account off in *Staff Accounts*. All their sessions end at once.
- **An Owner forgot their password:** the other Owner sets a new one, or use *Forgot password*.

The password variables (`OWNER_PASSWORD`, `ADMIN_PASSWORD` and so on) work only when an account is first created. Changing them later does **not** reset an existing account.

### The demo account

For showing the system or practising. It is an invented company with its own data; nothing in it touches real clients, and nothing is sent.

1. *Settings › Staff Accounts* → **Demo account**, the first box on the page (only Owners see it) → type a password of 12 or more characters, with a capital letter, a small letter and a number → *Switch the demo on*. The button *Demo account* above the staff list in *Staff & Salaries* and on the Owner pages opens the same page, and so does a search for "demo".
2. Sign in with `demo@betterwaymortgages.ae` and that password, on the web or in either phone app. *Try everything* lists all situations.
3. *Start again* brings the first data back, for everyone who is in the demo at that moment. It also starts again once a day while nobody uses it, and with every new version of the server.
4. Switch it off when it is no longer needed. Everyone in the demo is signed out at once.

---

### Check-in and visits

- **On the office Wi-Fi a check-in is one press, without a photo.** It counts at once with the person's own phone (or computer) and a location near the office. What remains against a check-in for a colleague is the phone: a second one waits, and a colleague's one is refused. Everywhere else the live photo stays.
- **The office Wi-Fi** is *Betterway_Mortgage* or *Betterway_Guest*. The name proves nothing, because a hotspot at home can have the same one, and a browser does not tell it. What counts is the public internet address of the office, which only the server sees.
- **The server learns that address by itself:** when an Owner or the Office Admin checks in with the phone app (their own phone, on the office router, inside the office with an exact and real location), the address is saved and the Owners are told. A check-in of anybody else teaches nothing.
- **Or by hand:** an Owner or the Office Admin opens *Check In* or *Check-ins to Approve* in the office, on the office Wi-Fi, and presses *This is the office internet*. Until the address is saved only the reception code from the phone app counts at once; every other check-in waits for a manager.
- **The office gets a new internet line, router or address:** the same again. The Owners and the Office Admin get a message when somebody checks in from the office Wi-Fi and the address is not known. Remove the old address under *Office internet*. A new router with another range than the one in `src/server/domain/office-place.ts` needs a change there; the button works with every router.
- **Somebody has a new phone:** their first check-in waits. Tick *This is their own new phone* when you approve it.
- **The camera or the location of a phone does not work:** the person opens *My badge*, and the Office Admin or HR scans it on the reception screen or with the app.
- **An older version of the phone app** (before 4.16.0) also counts on the office Wi-Fi, as long as the person has not used another phone or browser for a check-in. The server cannot tell such phones apart, so *Check-ins to Approve* shows *with an older app*. Away from the office Wi-Fi its check-ins wait, because it sends no photo.
- **Forgotten visits** are closed by the system in the evening (setting `field_duty_auto_stop_hour`) and wait for the manager.
- **Photos and places** are deleted after 90 days (setting `gps_retention_days`; change `public/privacy.html` with it).

### Where outside services are connected

| Service | Where |
|---|---|
| Outgoing email (password links, bank submissions) | `SMTP_*` variables on the server |
| Voice and video calls between colleagues | `LIVEKIT_*` variables on the server ([deploy/livekit/README.md](../deploy/livekit/README.md)) |
| Phone notifications | `FCM_SERVICE_ACCOUNT_JSON` and `VAPID_*` on the server |
| AI assistant, Google Workspace, Meta lead forms, e-signature, bank rate feeds | *Settings › Integrations* |
| MOHRE employer number and WPS routing code | *Settings › Company Settings*. Without them, and without the IBAN, MOHRE number and bank routing code on each staff file, *Pay Salaries* does not make the bank file and says what is missing |

There is no company phone line (PBX) or WhatsApp Business service connected. Calls and messages to clients open in the phone's own dialler or in WhatsApp, and the system keeps a record of them. The old `ZADARMA_*`, `WHATSAPP_*` and `RESEND_API_KEY` variables do nothing.

---

## 5. Timed Jobs

| Job | When (Dubai) | Runs from |
|---|---|---|
| EIBOR and bank rates | Every hour, if a newer rate is due (weekdays after about 12:15) or the saved one is over 6 hours old | Inside the server. The Cloudflare Worker `betterway-os-cron` is a second way (weekdays 12:45) |
| Nightly backup | First hour after midnight | Inside the server (section 6) |
| Enquiries without an answer for one hour: the team is alerted again, then every hour up to six times | Checked every minute | Inside the server |
| People who are not checked in one hour after the office opens: their manager is told | Checked every minute | Inside the server |
| Open questions to staff and follow-ups in case groups: the person is reminded; whoever asked, or the leader of the group, is told once when it is late | Working days, 09:00 to 18:00 | Inside the server |
| Late stages and bank document requests open for more than 48 hours | Every hour | Inside the server |
| Visits nobody finished: closed in the evening and shown to the manager | Checked every minute | Inside the server |
| Expired sessions and codes, GPS points, check-in photos and places (90 days), unfinished uploads | Every hour | Inside the server |
| Check for new versions of bank forms | Once a day | Inside the server |

The jobs inside the server run only while `SCHEDULER_ENABLED=true` and the server is awake: on Cloud Run, minimum instances 1 with CPU always allocated.

To run the rate update by hand (read the secret without showing it on the screen):

```bash
read -rsp "CRON_SECRET: " CRON_SECRET; echo
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://os.betterwaymortgages.ae/api/v1/rates/cron-sync
unset CRON_SECRET
```

---

## 6. Backups

**Every night:** the server saves the Master Excel workbook (17 sheets) in the private storage folder `daily-backups`, in the first hour after midnight. It needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or the `R2_*` values. If a try fails, the Owners get a message and the server tries again every hour. It refuses a folder that is open to the public.

**Check it once a week:** *Settings › Backups & Excel Export* shows when the last nightly copy was saved. Old files are not deleted by the system: remove what is no longer needed, because the files hold client data.

**By hand:** the same screen downloads the workbook. Keep it only in the company's protected storage.

**If the server cannot do it** (for example `SCHEDULER_ENABLED=false`), use the GitHub workflow `daily-backup.yml`, which is turned off:

1. Add these GitHub repository secrets: `DATABASE_URL`, `APP_SECRET`, `PG_CA_CERT` if the database needs it, and `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` or the `R2_*` values.
2. *Actions → Betterway OS Daily Master Excel Backup → Enable workflow*, then *Run workflow* once.
3. Check that the new `.xlsx` file is in the private `daily-backups` storage folder. The workflow never keeps backups on GitHub.

The workbook is a readable copy of the data, not a full database copy. For a full restore, use the database provider's backup. Keep `APP_SECRET` in a safe place next to every backup: without it the saved connection passwords cannot be read. Try a restore into an empty test database twice a year.

---

## 7. Phone App Downloads

- Staff download from `https://os.betterwaymortgages.ae/get-app` (Betterway OS) and `/get-inside` (Betterway Inside). The old address `download.betterwaymortgages.ae` leads to the same page.
- Each build sends its file to the server (signed with `BW_CMS_REVALIDATE_SECRET`, or `BW_INTAKE_HMAC_SECRET` when that is not set). The server keeps it in the company's private storage. As a second way, the server fetches the file from the code repository.
- Small updates go the same way, without a new file. If phones do not get them: open *Actions* and look at the job **publish-update**. An answer `401` means that the secret on GitHub and on the server differ.
- Versions before Betterway OS 4.16.0 and Betterway Inside 1.4.0 cannot update by themselves. They need one last download. **The apps never ask for it.** To make them ask after all, for a build that must not be used any more, set `BW_MOBILE_MIN_BUILD` or `BW_INSIDE_MIN_BUILD` on the server to the oldest build that is still good.
- **Before the code repository becomes private:**
  1. Set `BW_GITHUB_TOKEN` on the server: a fine-grained token with *Contents: read* for this repository only.
  2. Put the current version live.
  3. Open both download addresses once and check that the file arrives.
  4. Make the repository private, then open both addresses again.

---

## 8. The Other Setups (Not in Use)

**AWS Lightsail / EC2** ([DEPLOY-LIGHTSAIL.md](DEPLOY-LIGHTSAIL.md)): update with

```bash
cd betterwayos && git checkout main && git pull
cd deploy/lightsail && docker compose --env-file ../../.env up -d --build
```

After editing `.env`, recreate the container; a plain `restart` does not read the file again:

```bash
docker compose --env-file ../../.env up -d --force-recreate betterwayos
```

Its `backup` container writes `betterwayos-YYYY-MM-DD.tgz` to `BACKUP_DIR` every 24 hours and keeps 14 days. To restore:

```bash
docker run --rm -v betterway-data:/data -v "$PWD/backups":/b alpine:3.20 \
  tar xzf /b/betterwayos-YYYY-MM-DD.tgz -C /data
```

**AWS ECS Fargate** ([AWS_CLOUDFLARE_DEPLOYMENT.md](AWS_CLOUDFLARE_DEPLOYMENT.md)): *Actions → Deploy to AWS ECS Fargate → Run workflow*. Logs are in CloudWatch, group `/ecs/betterway-os`. Secrets are in AWS Secrets Manager (`betterway-os/production`); run the workflow again after a change.
