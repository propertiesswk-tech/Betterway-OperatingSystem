# Live Hosting: Google Cloud Run + Cloudflare

This is how Betterway OS runs today. The two AWS guides ([DEPLOY-LIGHTSAIL.md](DEPLOY-LIGHTSAIL.md), [AWS_CLOUDFLARE_DEPLOYMENT.md](AWS_CLOUDFLARE_DEPLOYMENT.md)) describe other setups that are prepared but not in use.

```
Browsers and phone apps
        │
        ▼
Cloudflare: os.betterwaymortgages.ae and hub.betterwaymortgages.ae
        │  Worker "betterway-os-edge" adds the origin-lock header
        ▼
Google Cloud Run: service "betterway-os", region me-central1 (Doha, Qatar)
        │
        ▼
PostgreSQL (schema "betterway") + private file storage
```

> **Data location:** the server is in Doha, not in the UAE. Name this country in the supplier data protection agreement, and check it with the lawyer before moving or adding data.

---

## 1. How a Change Goes Live

1. Work on a branch and open a pull request. `CI` runs type checks, the build, the main test suites, the browser test and the PostgreSQL tests. Run `npm test` yourself first: it runs all 56.
2. Merge to `main`. `CI` runs again on `main`.
3. When it passes, **Deploy to Google Cloud Run** (`.github/workflows/deploy-cloudrun.yml`) starts by itself. Google Cloud Build builds the `Dockerfile` and the new version replaces the old one.
4. The workflow then opens `https://os.betterwaymortgages.ae/api/health`. If there is no answer after about a minute, the run is marked as failed.

To deploy without a new change: *Actions → Deploy to Google Cloud Run → Run workflow*.

Only the program changes. Variables, secrets, scaling and network settings of the service stay as they are.

**Going back:** in the Google Cloud console open *Cloud Run → betterway-os → Revisions*, choose the last good one and send all traffic to it. Then undo the change on `main`, or the next deploy brings it back.

### Settings on GitHub

*Settings → Secrets and variables → Actions*

| Name | Kind | Value |
|---|---|---|
| `GCP_PROJECT_ID` | Variable | Google Cloud project that holds the service |
| `GCP_REGION` | Variable | `me-central1` |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` + `GCP_SERVICE_ACCOUNT` | Secrets | Sign-in from GitHub to Google without a stored key (in use) |
| `GCP_SA_KEY` | Secret | Service account key; only needed when the two above are not set |

The deploy service account needs *Cloud Run Admin*, *Service Account User* (on the runtime service account), *Cloud Build Editor*, *Artifact Registry Administrator* and *Storage Admin*. If something is missing, the first step of the run names it.

---

## 2. Settings on the Cloud Run Service

*Cloud Run → betterway-os → Edit and deploy new revision → Variables and secrets.* Keep secrets in Secret Manager and link them here. The full list with explanations is in [`.env.example`](../.env.example).

| Setting | Why |
|---|---|
| `DATABASE_URL`, `PG_SCHEMA=betterway`, `REQUIRE_DATABASE_URL=true` | The server refuses to start without its database, instead of opening an empty one |
| `APP_SECRET`, `REQUIRE_APP_SECRET=true` | Encrypts the stored connection passwords. Keep a copy in a safe place: without it they cannot be read again |
| `BW_SESSION_SECRET` | Signs client and partner portal sign-ins |
| `BW_CLOUDFLARE_EDGE_SECRET` | The origin lock. Must match the value the Cloudflare Worker sends |
| `CRON_SECRET` | Lets the timed rate update in (section 4) |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or `R2_*` | **Required here.** Cloud Run's own disk is emptied with every new version, so files must go to private storage |
| `TRUST_PROXY=true`, `BEHIND_CLOUDFLARE=true`, `COOKIE_SECURE=true` | Correct visitor addresses and secure cookies behind Cloudflare |
| `SCHEDULER_ENABLED=true` with **minimum instances 1** and **CPU always allocated** | The hourly reminders and clean-up run inside the server, so it must not sleep |
| Memory 2 GB or more | PDF files are made with a built-in browser |
| `BW_GITHUB_TOKEN` | Read-only token (Contents: read, this repository only). Needed to fetch the phone app files once the repository is private |
| `BW_CMS_REVALIDATE_SECRET` | Lets the app builds announce a new version. The same value must be a GitHub secret. Cloud Run refuses requests over 32 MB, so the app files themselves are fetched by the server on the first download |
| `BW_APP_UPDATE_SECRET` (optional, recommended) | Signs the small app updates with a value of their own. The same value must be a GitHub secret |
| `DEMO_ENABLED`, `DEMO_PASSWORD` (optional) | Switch the demo account on from the server, with a password of 12 or more characters. Not needed when an Owner switches it on under *Staff Accounts* |

---

## 3. Cloudflare

| Worker | Address or timer | What it does |
|---|---|---|
| `betterway-os-edge` | `os.` and `hub.betterwaymortgages.ae` | Sends every request to Cloud Run with the origin-lock header. Keeps `/assets/`, `/academy/` and `/brand/` files for one day. Everything else is fetched with `cache: 'no-store'`: pages and data differ per person and must never be stored |
| `betterway-os-cron` | Monday to Friday 12:45 Dubai (`45 8 * * MON-FRI` UTC) | A second way to start the rate update; the server does it by itself (section 4). In December 2026 the server refused every call (`401`), because the two `CRON_SECRET` values differ: save the same value on both sides, or delete this Worker |
| `betterway-app-download` | `download.betterwaymortgages.ae` | Sends every visitor of the old address to `https://os.betterwaymortgages.ae/get-app` |

The code of these Workers is kept in Cloudflare, not in this repository. In Cloudflare, days in a timer count from Sunday (`1-5` is Sunday to Thursday), so write `MON-FRI`. The origin-lock value is the Worker's secret `EDGE_SECRET`; never write it in the code or in a document.

**Origin lock:** the server answers `403` to every request without the right `X-Betterway-Edge-Secret` header, except `/api/health`. So the Cloud Run address cannot be used to go around Cloudflare.

**Changing the origin-lock value:** the server accepts one value at a time, so do both steps right after each other, outside office hours: change the Worker's secret `EDGE_SECRET`, then `BW_CLOUDFLARE_EDGE_SECRET` on Cloud Run. The system is closed for the minute in between.

---

## 4. Timed Jobs

| Job | Runs from | Status |
|---|---|---|
| EIBOR and bank rates | Inside the server: every hour it checks whether a newer rate is due (weekdays after about 12:15) or the saved one is over 6 hours old. Also when it starts and when someone opens old rates | On while the server is awake |
| Reminders for late stages and open bank requests, clean-up of expired data, daily bank form check | Inside the server, every hour | On while the server is awake |
| Nightly Excel backup | Inside the server, in the first hour after midnight, to the private `daily-backups` storage. A failed try is repeated every hour | On while the server is awake and private storage is set. See [OPERATIONS-RUNBOOK.md](OPERATIONS-RUNBOOK.md), section 6 |
| `daily-backup.yml` | GitHub | Turned off on GitHub; the server does this work |
| `scheduled-jobs.yml` | GitHub | Turned off on GitHub; the server does this work |

---

## 5. Check After a Deploy

```bash
curl -fsS https://os.betterwaymortgages.ae/api/health
```

A healthy answer has `"ok":true` and `"status":"operational"`. The Owners and the IT role, when signed in, also see the version, the database type and whether the origin lock is on; nobody else does.
