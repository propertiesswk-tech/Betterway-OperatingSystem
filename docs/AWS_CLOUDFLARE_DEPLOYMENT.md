# Production deployment: AWS (me-central-1) + Cloudflare

```
Phone app / browser ──► Cloudflare (os.betterwaymortgages.ae, proxied, SSL Full (strict))
                            │  adds X-Betterway-Edge-Secret
                            ▼
                   AWS ALB (HTTPS, accepts Cloudflare IPs only)
                            ▼
                   ECS Fargate: 2–6 containers (CPU autoscaling), logs in CloudWatch
                            ▼
                   Supabase (database, storage, realtime)
```

**Today the OS runs on AWS Amplify**, connected to this repository: each merge to `main` goes live at
`os.betterwaymortgages.ae` (a DNS-only Cloudflare CNAME to the Amplify app), and pull requests get an
Amplify preview. Nothing below is needed for that.

The rest of this guide is an optional move to ECS Fargate. Everything for it is one CloudFormation
stack: `infra/aws/betterway-os-ecs.yaml`. There is no deploy workflow for it: build the Docker image,
push it to ECR as `:latest` and force a new ECS deployment yourself (or add a workflow back).

App Runner is not used: AWS closed it to new customers on 30 April 2026, and it never ran in me-central-1.

Do the steps in order. Steps 1–6 are one-time.

## 1. Domain

`betterwaymortgages.ae` is already active in Cloudflare (it also serves the website). Nothing to do here.
Email addresses stay on `betterwaymortgages.com`.

## 2. Runtime secret (AWS Secrets Manager, region me-central-1)

Create one secret, type **Other**, named `betterway-os/production`, as key/value pairs. Copy the
current values from where the app runs today (AWS Amplify → Hosting → Environment variables, and the Supabase dashboard).

Required:

| Key | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key |
| `BW_SESSION_SECRET` | keep the current value, or every user is signed out |
| `BW_CLOUDFLARE_EDGE_SECRET` | new random value: `openssl rand -hex 32`. Also used in step 5 |
| `CRON_SECRET` | random value |

Add any of these the app uses today: `BW_CLIENT_PORTAL_SECRET`, `BW_PARTNER_PORTAL_SECRET`,
`BW_INTAKE_HMAC_SECRET`, `BW_CMS_REVALIDATE_SECRET`, `BW_HIKVISION_HMAC_SECRET`, `BW_RATES_INGEST_SECRET`,
`BW_BANK_MAIL_WEBHOOK_SECRET`, `RESEND_API_KEY`, `BW_MAIL_FROM`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`,
`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, the `BW_EIBOR_*` keys,
calls (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) and phone ringing
(`FCM_SERVICE_ACCOUNT_JSON`); see `mobile/LAUNCH.md`.

Keys can be added or removed later without touching the stack: run the deploy workflow again to restart with them.
Copy the secret's **ARN**.

## 3. Create the AWS stack

AWS console, region **Middle East (UAE) me-central-1** → CloudFormation → **Create stack** → upload
`infra/aws/betterway-os-ecs.yaml` → stack name `betterway-os`.

- `SecretArn`: the ARN from step 2.
- `ServiceRunning`: leave `false`.
- `CreateGitHubOidcProvider`: `false` only if IAM → Identity providers already lists `token.actions.githubusercontent.com`.

Tick "I acknowledge that AWS CloudFormation might create IAM resources" and create.

While it says `CREATE_IN_PROGRESS`, open **Certificate Manager** (same region) → the pending certificate
for `os.betterwaymortgages.ae` → copy its CNAME name and value. In Cloudflare → DNS, add that CNAME
with proxy status **DNS only** (grey cloud). The stack completes a few minutes later.

From the stack's **Outputs** tab, note `DeployRoleArn` and `LoadBalancerDns`.

## 4. GitHub

Repository → Settings → Secrets and variables → Actions → **New repository secret**:

- `AWS_ROLE_TO_ASSUME` = `DeployRoleArn`
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (built into the web pages)
- `CRON_SECRET` (same value as in step 2; runs the weekday rates sync)
- Optional, to purge Cloudflare's cache after each deploy: `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN` (permission: Zone → Cache Purge).

Then build and push the container image to ECR (`docker build` + `docker push` to `:latest`) and update the ECS service (or add a GitHub Actions workflow using `AWS_ROLE_TO_ASSUME`). Note that primary production hosting runs automatically via AWS Amplify on every push to `main` using `amplify.jsonc`.

## 5. Start the service and point Cloudflare at it

1. CloudFormation → `betterway-os` → **Update** → use current template → `ServiceRunning` = `true`.
2. Cloudflare → DNS: CNAME `os` → `LoadBalancerDns`, **Proxied** (orange cloud).
3. Cloudflare → SSL/TLS → Overview: **Full (strict)**. SSL/TLS → Edge Certificates: **Always Use HTTPS** on.
4. Cloudflare → Rules → **Transform Rules** → Modify Request Header → create rule:
   - When: Hostname equals `os.betterwaymortgages.ae`
   - Set static: `X-Betterway-Edge-Secret` = the `BW_CLOUDFLARE_EDGE_SECRET` value from step 2.

## 6. Check it

```bash
curl -s https://os.betterwaymortgages.ae/api/health
```

It should return `"status":"operational"`. Then sign in on the web and in the phone app. The phone app talks
only to `os.betterwaymortgages.ae`; older installs that used another address must update the app.

Requests that skip Cloudflare are refused twice: the load balancer only accepts Cloudflare's IP ranges,
and the app answers `ORIGIN_LOCKED` without the edge secret.

## Running it

- **Deploy:** merge to `main`. Watch Actions; the job waits until the new containers are healthy.
- **Logs:** CloudWatch → Log groups → `/ecs/betterway-os`. Metrics: ECS → `betterway-os` (Container Insights).
- **Rollback:** a rollout that fails health checks rolls back by itself. To undo a bad change that is healthy, revert the commit on `main`.
- **Scale:** 2 containers minimum (one per availability zone), up to 6 at 60 % CPU. Change `MinCapacity` / `MaxCapacity` in the template.
- **Cloudflare IP ranges:** listed in the template's `Mappings`. If Cloudflare publishes new ranges (https://www.cloudflare.com/ips-v4/), update them and the stack.

