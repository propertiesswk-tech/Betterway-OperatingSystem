# Betterway OS v5 — Operations Runbook

Operational reference for the **IT & Marketing**, **Office Admin**, and **Co-Owner** roles managing live production deployments.

---

## 1. Routine Code Updates

### Stack A — AWS Lightsail / UAE EC2 (`deploy/lightsail/`)

```bash
cd betterwayos && git checkout main && git pull
cd deploy/lightsail
docker compose --env-file ../../.env up -d --build
docker compose --env-file ../../.env logs --tail 50 betterwayos
```

Wait for `[Betterway OS v5] Listening on http://0.0.0.0:8080 (scheduler=enabled)` and `healthy` status in `docker compose --env-file ../../.env ps`.

### Stack B — AWS ECS Fargate UAE (`me-central-1`)

1. Merge verified changes to `main` (ensure `CI` workflow — including `verify` and `verify-postgres` — is green).
2. Trigger **Actions → Deploy to AWS ECS Fargate (`deploy-ecs.yml`)** via `workflow_dispatch` (or push a release tag `v*`).
3. The workflow builds the 3-stage `Dockerfile`, pushes `:latest` and `:<sha>` to ECR `betterway-os`, updates ECS service `betterway-os`, and waits for steady-state health checks on `/api/health`.
4. Failed rollouts are automatically rolled back by ECS Deployment Circuit Breaker.

---

## 2. Health Checks & Log Inspection

- **Public Endpoint:** `curl -fsS https://os.betterwaymortgages.ae/api/health`
  - Confirms `"ok":true`, `"status":"operational"`, `"db":"postgres"` (or `"sqlite"`), `"dbOk":true`, and `"originLocked":true` (when `BW_CLOUDFLARE_EDGE_SECRET` is active).
- **Stack A Logs:** `docker compose --env-file ../../.env logs -f betterwayos` (inside `deploy/lightsail/`).
- **Stack B Logs:** AWS CloudWatch Logs group `/ecs/betterway-os` in region `me-central-1`.

---

## 3. Rotating Environment Secrets

- **Stack A (Lightsail / EC2):** Edit `.env` (`chmod 600 .env`) and recreate the container (a plain `restart` does not reload `.env`):
  ```bash
  cd deploy/lightsail && docker compose --env-file ../../.env up -d --force-recreate betterwayos
  ```
- **Stack B (ECS Fargate):** Update the JSON key/value secret `betterway-os/production` in AWS Secrets Manager (`me-central-1`), then run `deploy-ecs.yml` (or `aws ecs update-service --force-new-deployment`) so `scripts/start-server.mjs` hydrates the updated `BW_SECRETS_JSON`.

---

## 4. Resetting Staff or Leadership Passwords

- **Standard Staff Accounts:** **Office Admin** or **Co-Owner** resets the password in-app under **Team / Settings → Staff Master List** (or **My Password** self-service reset flow). Changing or resetting a password rotates the session `pv` fingerprint, immediately invalidating all active sessions for that user.
- **Co-Owner Emergency Reset:** Only a **Co-Owner** can reset an `OWNER` account, or rotate via environment override (`OWNER_PASSWORD` / `OWNER2_PASSWORD` applied carefully on redeploy and immediately changed in-app afterwards). Never enter secrets into terminal command history unmasked:
  ```bash
  read -rsp "New password: " P; echo
  # Update .env or Secrets Manager securely, recreate service, then unset P
  unset P
  ```

---

## 5. Authoritative Cron & Backup Operations

| Workflow | Schedule (GST / UTC) | Action | Storage / Target |
|---|---|---|---|
| `.github/workflows/scheduled-jobs.yml` | Weekdays 12:30 PM & 2:00 PM GST (`30 8 * * 1-5`, `0 10 * * 1-5` UTC) | Calls `GET /api/v1/rates/cron-sync` with `Authorization: Bearer $CRON_SECRET` | Syncs CBUAE EIBOR & bank rate snapshots |
| `.github/workflows/daily-backup.yml` | Daily 00:00 GST (`0 20 * * *` UTC) | Runs `npx tsx scripts/daily-backup.ts` against `DATABASE_URL` | Uploads 17-sheet `.xlsx` exclusively to private Supabase `daily-backups` bucket (and R2 if configured). Never writes GitHub PII artifacts. |
| Lightsail `backup` container | Every 24 hours | Compresses `/data` + `sqlite3 .backup` snapshot to `BACKUP_DIR/betterwayos-YYYY-MM-DD.tgz` | Local 14-day retention |

### Restoring a Lightsail `/data` Archive

```bash
docker run --rm -v betterway-data:/data -v "$PWD/backups":/b alpine:3.20 \
  tar xzf /b/betterwayos-YYYY-MM-DD.tgz -C /data
```

Always preserve `APP_SECRET` (and `/data/.secret` if SQLite-local auto-generated) alongside backups; encrypted integration credentials require the same encryption key after restoration.
