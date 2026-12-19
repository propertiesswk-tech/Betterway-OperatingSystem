# Stack B — Corporate Enterprise AWS ECS Fargate (UAE `me-central-1`) + Cloudflare

Stack B runs **Betterway OS v5** as a multi-task, auto-scaling **Amazon ECS Fargate** deployment in **Middle East (UAE) `me-central-1`** behind an Application Load Balancer locked to Cloudflare IP ranges and verified by a Cloudflare Origin Lock header.

```
Web & Mobile Clients ──► Cloudflare (os.betterwaymortgages.ae, Proxied, SSL Full (strict))
                              │  Injects X-Betterway-Edge-Secret
                              ▼
                        AWS ALB (HTTPS :443, accepts Cloudflare IPv4 CIDRs only)
                              │  Forwards HTTP :8080 (health check: /api/health)
                              ▼
                        ECS Fargate Service (2–6 tasks, 1 vCPU / 2 GB RAM each, SCHEDULER_ENABLED=false)
                          scripts/start-server.mjs ──► hydrates BW_SECRETS_JSON ──► dist/server/index.mjs
                              │
                              ▼
                        PostgreSQL / Supabase (port 5432, PG_SCHEMA=betterway) + Private Storage + CloudWatch (/ecs/betterway-os)
```

---

## Architecture Highlights (`infra/aws/betterway-os-ecs.yaml`)

- **Region & Networking:** UAE `me-central-1`, 2-AZ VPC (`10.40.0.0/16`), public subnets with task security group allowing TCP `8080` strictly from `AlbSecurityGroup`.
- **Double Origin Protection:**
  1. `AlbSecurityGroup` restricts inbound HTTPS `:443` strictly to Cloudflare's published IPv4 CIDRs.
  2. Cloudflare Transform Rules inject `X-Betterway-Edge-Secret`, validated on every non-`/api/health` request by Fastify (`403 ORIGIN_LOCKED` otherwise).
- **Task Sizing & Runtime:** `Cpu: '1024'` (1 vCPU), `Memory: '2048'` (2 GB RAM for headless Chromium PDF rendering), `PORT=8080`, `CHROME_PATH=/usr/bin/chromium`, `PG_SCHEMA=betterway`, `REQUIRE_DATABASE_URL=true`, `SCHEDULER_ENABLED=false`, `TRUST_PROXY=true`, `BEHIND_CLOUDFLARE=true`, `COOKIE_SECURE=true`.
- **Scaling & Resilience:** 2 tasks minimum across 2 AZs (`MinCapacity: 2`, `MaxCapacity: 6` at 60% CPU), ECS deployment circuit breaker with automatic rollback, CloudWatch Logs (`/ecs/betterway-os`, 90-day retention).
- **Authoritative Cron Separation:** Because multiple Fargate tasks run concurrently, `SCHEDULER_ENABLED` is `'false'`. Weekday EIBOR syncs (`.github/workflows/scheduled-jobs.yml`) and 00:00 GST 17-sheet Excel backups (`.github/workflows/daily-backup.yml`) execute from GitHub Actions. Multi-task locks, rate limits (`app_rate_limits`), and FCM live-acks (`live_ack_tokens`) share PostgreSQL state across all tasks.

---

## Step-by-Step Provisioning

### 1. Create Runtime Secret in AWS Secrets Manager (`me-central-1`)

Create one **Other** secret named `betterway-os/production` containing JSON key/value pairs hydrated at boot by `scripts/start-server.mjs`:

| Required Key | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL / Supabase session pooler URI (port `5432`) |
| `PG_CA_CERT` | Provider root CA PEM if required (escaped `\n` supported) |
| `APP_SECRET` | 32+ hex char encryption key for stored credentials (`REQUIRE_APP_SECRET=true` recommended) |
| `BW_SESSION_SECRET` | 32+ hex char HMAC key for `bw_sid` staff sessions |
| `BW_CLOUDFLARE_EDGE_SECRET` | Shared origin-lock secret injected by Cloudflare Transform Rules |
| `CRON_SECRET` | Shared Bearer secret for `.github/workflows/scheduled-jobs.yml` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Private `client-vault` and `daily-backups` bucket access |

Add optional integration keys as needed (`BW_INTAKE_HMAC_SECRET`, `BW_CMS_REVALIDATE_SECRET`, `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET`, `BW_HIKVISION_HMAC_SECRET`, `BW_BANK_MAIL_WEBHOOK_SECRET`, `SMTP_*` (outgoing bank emails; also editable in Settings), `RESEND_API_KEY`, `GEMINI_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `ZADARMA_*`, `WHATSAPP_*`, `FCM_SERVICE_ACCOUNT_JSON`, `VAPID_*`, `BW_MOHRE_EMPLOYER_ID`).

Copy the secret **ARN**.

### 2. Deploy CloudFormation Stack (`infra/aws/betterway-os-ecs.yaml`)

1. Open **AWS CloudFormation** in **`me-central-1`** and upload `infra/aws/betterway-os-ecs.yaml` as stack `betterway-os`.
2. Set `SecretArn` to the Secrets Manager ARN, leave `ServiceRunning='false'`, and set `GitHubRepo` to `<org>/BETTERWAYOS` (set `CreateGitHubOidcProvider='false'` if `token.actions.githubusercontent.com` already exists in IAM).
3. While creation pauses on ACM DNS validation, open **AWS Certificate Manager (`me-central-1`)**, copy the validation CNAME, and create it in **Cloudflare DNS** as **DNS only** (grey cloud).
4. Record `DeployRoleArn` and `LoadBalancerDns` from the stack **Outputs**.

### 3. Configure GitHub Secrets & Push First Image

Add repository secrets under **Settings → Secrets and variables → Actions**:
- `AWS_ROLE_TO_ASSUME`: `DeployRoleArn` from CloudFormation Outputs
- `CRON_SECRET`, `DATABASE_URL`, `APP_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (for `scheduled-jobs.yml` and `daily-backup.yml`)
- Optional Cloudflare cache purge: `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`

Run **Deploy to AWS ECS Fargate (`deploy-ecs.yml`)** via `workflow_dispatch` (or push a `v*` release tag) to build the `Dockerfile`, push to ECR `betterway-os`, and deploy.

### 4. Activate ECS Service & Cloudflare Origin Lock

1. Update the `betterway-os` CloudFormation stack setting `ServiceRunning='true'`.
2. In **Cloudflare DNS**, point CNAME `os` → `LoadBalancerDns` (**Proxied** / orange cloud).
3. In **Cloudflare SSL/TLS**, set mode to **Full (strict)** and enable **Always Use HTTPS**.
4. In **Cloudflare Rules → Transform Rules → Modify Request Header**:
   - Match hostname equals `os.betterwaymortgages.ae`
   - Set static header `X-Betterway-Edge-Secret` to the exact `BW_CLOUDFLARE_EDGE_SECRET` stored in AWS Secrets Manager.

### 5. Verify Production Health

```bash
curl -fsS https://os.betterwaymortgages.ae/api/health
```

Expected response includes `"ok":true,"status":"operational","db":"postgres","dbOk":true,"originLocked":true`.

---

## Optional EC2 + Nginx Compose Alternative (`infra/aws/docker-compose.aws.yml`)

For a single UAE EC2 instance terminating a Cloudflare Origin CA certificate in Nginx instead of ALB + Fargate, place `origin.crt` and `origin.key` under `infra/aws/certs/` and run:

```bash
docker compose --env-file .env -f infra/aws/docker-compose.aws.yml up -d --build
```

`infra/aws/nginx-cloudflare.conf` restores `CF-Connecting-IP`, disables buffering on SSE endpoints (`/api/(chat|inside|notifications|field-gps)/stream`), and forwards traffic to `betterway-os:8080`.

## Google Cloud Run Origin (`.github/workflows/deploy-cloudrun.yml`)

`os.betterwaymortgages.ae` and `hub.betterwaymortgages.ae` are Cloudflare Worker custom domains on `betterway-os-edge`. The Worker forwards every request to the Cloud Run service `betterway-os`, adding the `X-Betterway-Edge-Secret` origin lock.

The workflow deploys `main` to that service after a green CI run on a push to `main`, and can also be run by hand (*Actions → Deploy to Google Cloud Run → Run workflow*). It builds the repository `Dockerfile` with Cloud Build (`gcloud run deploy --source .`). Only the image changes: the service keeps its environment variables, secrets, scaling and ingress settings. It then checks `https://os.betterwaymortgages.ae/api/health`.

Repository settings it needs:

| Name | Kind | Value |
|---|---|---|
| `GCP_PROJECT_ID` | Variable | Google Cloud project that holds the service |
| `GCP_REGION` | Variable | Region of the `betterway-os` Cloud Run service |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` + `GCP_SERVICE_ACCOUNT` | Secrets | Workload Identity Federation (preferred, no stored key) |
| `GCP_SA_KEY` | Secret | Service account JSON key, used only when Workload Identity is not set |

The deploy service account needs *Cloud Run Admin*, *Service Account User* (on the runtime service account), *Cloud Build Editor*, *Artifact Registry Administrator* (the first source deploy creates the `cloud-run-source-deploy` repository) and *Storage Admin* (source upload bucket). The job fails at its first step, naming what is missing, until these are set.
