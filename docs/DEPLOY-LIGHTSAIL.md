# Stack A — AWS Lightsail / UAE EC2 + Docker Compose + Cloudflare Tunnel

> **Prepared, not in use.** The live system runs on Google Cloud Run: see [DEPLOY-CLOUDRUN.md](DEPLOY-CLOUDRUN.md). Use this guide only to move the system to one AWS server, for example to keep it in the UAE.

Stack A runs **Betterway OS v5** as a single-host containerized deployment behind **Cloudflare Tunnel** (`cloudflared`) with zero exposed inbound HTTP/HTTPS ports on the server firewall.

```
Users & Mobile Apps ──► Cloudflare Edge (DNS, WAF, HTTPS)
                              │  Encrypted outbound tunnel
                              ▼
                        AWS Lightsail / UAE EC2 Host
                          deploy/lightsail/docker-compose.yml:
                            ├── betterwayos  (Fastify 5 + Vite 7 SPA on :8080, SCHEDULER_ENABLED=true)
                            ├── cloudflared  (outbound Cloudflare Tunnel connector)
                            └── backup       (daily /data + SQLite snapshot -> BACKUP_DIR, 14d retention)
                              │
                              ▼
                        Supabase PostgreSQL (same region, port 5432 session pooler, schema "betterway")
                        + Private daily-backups / client-vault Storage
```

---

## Stack Components (`deploy/lightsail/docker-compose.yml`)

| Service | Purpose | Security & Resource Policy |
|---|---|---|
| `betterwayos` | Built from root `Dockerfile` (`node:22-bookworm-slim`, Chromium PDF, non-root `node`, port `8080`) | `SCHEDULER_ENABLED=true`, `NODE_OPTIONS=--max-old-space-size=${NODE_HEAP_MB:-512}`, `no-new-privileges:true`, `json-file` logs (`10m` x 3) |
| `cloudflared` | Runs `tunnel --no-autoupdate run` using `TUNNEL_TOKEN` and forwards `os.betterwaymortgages.ae` → `http://betterwayos:8080` | `no-new-privileges:true`, `json-file` logs (`10m` x 3), depends on `betterwayos` healthy |
| `backup` | Alpine `3.20` sidecar archiving `/data` (plus consistent `sqlite3 .backup` snapshot if SQLite is used) to `BACKUP_DIR` every 24h | Excludes `.secret` and WAL/SHM files, enforces `umask 077`, prunes archives older than 14 days |

---

## First-Time Setup

1. **Create Cloudflare Tunnel:**
   - Open **Cloudflare Zero Trust → Networks → Tunnels** and create a tunnel named `betterway-os`.
   - Copy the tunnel token into `.env` as `TUNNEL_TOKEN`.
   - Add a **Public Hostname** `os.betterwaymortgages.ae` targeting service `http://betterwayos:8080`.
2. **Provision Server & Start Containers:**
   - Launch an Ubuntu LTS instance (Lightsail or UAE EC2 `me-central-1` with at least 2 GB RAM for Chromium PDF rendering; set `NODE_HEAP_MB=512` on 1–2 GB instances or `1024` on 4 GB+ instances).
   - Install Docker Engine + Compose plugin, allow only SSH (or Tailscale/bastion) inbound.
   - Clone the repository and configure `.env`:
     ```bash
     git clone <repository-url> betterwayos && cd betterwayos
     cp .env.example .env
     chmod 600 .env
     # Populate DATABASE_URL, PG_SCHEMA=betterway, APP_SECRET, BW_SESSION_SECRET, TUNNEL_TOKEN, etc.
     cd deploy/lightsail
     docker compose --env-file ../../.env up -d --build
     docker compose --env-file ../../.env logs -f betterwayos
     ```
   - Leave `BW_CLOUDFLARE_EDGE_SECRET` empty here unless Cloudflare adds the matching header; the tunnel already closes the server to everyone else.
3. **Wait for Startup & Seed:**
   - Wait until logs print `[Betterway OS v5] Listening on http://0.0.0.0:8080 (scheduler=enabled)` and `betterwayos` shows `healthy`.
   - If initial staff passwords were generated rather than supplied via `BW_DEFAULT_STAFF_PASSWORD`, record the one-time passwords printed once at first boot and rotate each account on first sign-in.

---

## Authoritative Scheduled Jobs

- **Weekday EIBOR & Bank Rate Sync:** The Cloudflare Worker `betterway-os-cron` calls `https://os.betterwaymortgages.ae/api/v1/rates/cron-sync` with `CRON_SECRET` (Mon–Fri 11:30 Dubai). It keeps working after a move, as long as the address and the secret stay the same. The GitHub workflow `scheduled-jobs.yml` does the same work and is turned off.
- **Daily 00:00 GST 17-Sheet Excel Backup:** `.github/workflows/daily-backup.yml` runs `scripts/daily-backup.ts` and uploads to the private Supabase `daily-backups` bucket or R2. It is turned off on GitHub until someone enables it: see [OPERATIONS-RUNBOOK.md](OPERATIONS-RUNBOOK.md), section 6. The `backup` container on this server works on its own.
- **In-Process Maintenance Timer (`SCHEDULER_ENABLED=true`):** Every hour: reminders for late stages and open bank requests, removal of expired sessions, codes, GPS points and unfinished uploads. Once a day: the bank form check. **Never run two Lightsail containers with `SCHEDULER_ENABLED=true` against the same database.**

---

## Common Pitfalls

- Always pass `--env-file ../../.env` when running `docker compose` inside `deploy/lightsail/` (including `ps`, `logs`, `restart`, and `down`), otherwise `${TUNNEL_TOKEN}` substitution fails.
- After editing `.env`, recreate containers with `docker compose --env-file ../../.env up -d --force-recreate betterwayos`.
- Verify health locally inside the container network or remotely via `curl -fsS https://os.betterwaymortgages.ae/api/health`.
