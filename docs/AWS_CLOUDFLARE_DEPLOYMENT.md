# Stack B — Corporate Enterprise AWS ECS Fargate (UAE `me-central-1`) + Cloudflare

> **Prepared, not in use.** The live system runs on Google Cloud Run: see [DEPLOY-CLOUDRUN.md](DEPLOY-CLOUDRUN.md). `deploy-ecs.yml` has not completed a deploy yet. Use this guide only to move the system to AWS in the UAE.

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
  2. Cloudflare Transform Rules inject `X-Betterway-Edge-Secret`, validated on every non-`/api/health` request by Fastify (`403` otherwise).
- **Task Sizing & Runtime:** `Cpu: '1024'` (1 vCPU), `Memory: '2048'` (2 GB RAM for headless Chromium PDF rendering), `PORT=8080`, `CHROME_PATH=/usr/bin/chromium`, `PG_SCHEMA=betterway`, `REQUIRE_DATABASE_URL=true`, `SCHEDULER_ENABLED=false`, `TRUST_PROXY=true`, `BEHIND_CLOUDFLARE=true`, `COOKIE_SECURE=true`.
- **Scaling & Resilience:** 2 tasks minimum across 2 AZs (`MinCapacity: 2`, `MaxCapacity: 6` at 60% CPU), ECS deployment circuit breaker with automatic rollback, CloudWatch Logs (`/ecs/betterway-os`, 90-day retention).
- **Authoritative Cron Separation:** Because multiple Fargate tasks run concurrently, `SCHEDULER_ENABLED` is `'false'`. Timed work must then come from outside: the Cloudflare Worker `betterway-os-cron` for the rates, and `.github/workflows/daily-backup.yml` for the backups (turned off until someone enables it). The hourly reminders and clean-up that run inside the server need one extra task with `SCHEDULER_ENABLED=true`. Multi-task locks, rate limits (`app_rate_limits`), and FCM live-acks (`live_ack_tokens`) share PostgreSQL state across all tasks.

---

## Step-by-Step Provisioning

### 1. Create Runtime Secret in AWS Secrets Manager (`me-central-1`)

Create one **Other** secret named `betterway-os/production` containing JSON key/value pairs hydrated at boot by `scripts/start-server.mjs`:

| Required Key | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL / Supabase session pooler URI (port `5432`) |
| `PG_CA_CERT` | Provider root CA PEM if required (escaped `\n` supported) |
| `APP_SECRET` | 32+ hex char encryption key for stored credentials (`REQUIRE_APP_SECRET=true` recommended) |
| `BW_SESSION_SECRET` | 32+ hex char key that signs client and partner portal sign-ins (staff sessions use random tokens kept in the database) |
| `BW_CLOUDFLARE_EDGE_SECRET` | Shared origin-lock secret injected by Cloudflare Transform Rules |
| `CRON_SECRET` | Shared Bearer secret for the timed rate update (Cloudflare Worker `betterway-os-cron`) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Private `client-vault` and `daily-backups` bucket access |

Add optional integration keys as needed (`BW_INTAKE_HMAC_SECRET`, `BW_CMS_REVALIDATE_SECRET`, `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET`, `BW_HIKVISION_HMAC_SECRET`, `BW_BANK_MAIL_WEBHOOK_SECRET`, `SMTP_*` (outgoing email), `GEMINI_API_KEY`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`, `VAPID_*`, `BW_GITHUB_TOKEN`). The MOHRE employer number is entered in *Settings › Company Settings*, not here.

Copy the secret **ARN**.

### 2. Deploy CloudFormation Stack (`infra/aws/betterway-os-ecs.yaml`)

1. Open **AWS CloudFormation** in **`me-central-1`** and upload `infra/aws/betterway-os-ecs.yaml` as stack `betterway-os`.
2. Set `SecretArn` to the Secrets Manager ARN, leave `ServiceRunning='false'`, and set `GitHubRepo` to `<owner>/<repository>` as it is on GitHub today (the template's default is an earlier address) (set `CreateGitHubOidcProvider='false'` if `token.actions.githubusercontent.com` already exists in IAM).
3. While creation pauses on ACM DNS validation, open **AWS Certificate Manager (`me-central-1`)**, copy the validation CNAME, and create it in **Cloudflare DNS** as **DNS only** (grey cloud).
4. Record `DeployRoleArn` and `LoadBalancerDns` from the stack **Outputs**.

### 3. Configure GitHub Secrets & Push First Image

Add repository secrets under **Settings → Secrets and variables → Actions**:
- `AWS_ROLE_TO_ASSUME`: `DeployRoleArn` from CloudFormation Outputs
- `DATABASE_URL`, `APP_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (for `daily-backup.yml`)
- Optional Cloudflare cache purge: `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`

Run **Deploy to AWS ECS Fargate (`deploy-ecs.yml`)** via `workflow_dispatch` (or push a `v*` release tag) to build the `Dockerfile`, push to ECR `betterway-os`, and deploy.

### 4. Activate ECS Service & Cloudflare Origin Lock

1. Update the `betterway-os` CloudFormation stack setting `ServiceRunning='true'`.
2. In **Cloudflare**, remove `os.betterwaymortgages.ae` from the Worker `betterway-os-edge`, then point CNAME `os` → `LoadBalancerDns` (**Proxied** / orange cloud). Do the same for `hub`.
3. In **Cloudflare SSL/TLS**, set mode to **Full (strict)** and enable **Always Use HTTPS**.
4. In **Cloudflare Rules → Transform Rules → Modify Request Header**:
   - Match hostname equals `os.betterwaymortgages.ae`
   - Set static header `X-Betterway-Edge-Secret` to the exact `BW_CLOUDFLARE_EDGE_SECRET` stored in AWS Secrets Manager.

### 5. Verify Production Health

```bash
curl -fsS https://os.betterwaymortgages.ae/api/health
```

Expected response: `"ok":true,"status":"operational"`. Signed in as an Owner or the IT role, it also shows `"db":"postgres"` and `"originLocked":true`.

---

## Optional EC2 + Nginx Compose Alternative (`infra/aws/docker-compose.aws.yml`)

For a single UAE EC2 instance terminating a Cloudflare Origin CA certificate in Nginx instead of ALB + Fargate, place `origin.crt` and `origin.key` under `infra/aws/certs/` and run:

```bash
docker compose --env-file .env -f infra/aws/docker-compose.aws.yml up -d --build
```

`infra/aws/nginx-cloudflare.conf` restores `CF-Connecting-IP`, disables buffering on SSE endpoints (`/api/(chat|inside|notifications|field-gps)/stream`), and forwards traffic to `betterway-os:8080`.
