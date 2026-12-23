# LiveKit Setup for Real Voice & Video Calls (Betterway OS & Betterway Inside)

Betterway OS v5 uses **LiveKit** (WebRTC SFU + embedded TURN/TLS) for real-time 1:1 and group HD voice/video calls inside **Betterway Inside** across Web browsers, Android (`com.betterwaymortgages.inside` and `com.betterwaymortgages.os`), and Safari PWA on iOS.

You have two ways to connect LiveKit:

---

## Option A — LiveKit Cloud (Fastest, 2 minutes)

1. Sign up at [cloud.livekit.io](https://cloud.livekit.io) and create a project in the closest region to the UAE (Middle East / Europe).
2. Open **Settings → Keys** and copy:
   - **WebSocket URL** (e.g. `wss://betterway-os-xxxx.livekit.cloud`)
   - **API Key** (e.g. `APIxxxxxxxxxxxx`)
   - **API Secret**
3. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` on the server: the Cloud Run service (keep the last two in Secret Manager), or `.env` / AWS Secrets Manager in the two other setups. There is no screen for them in Betterway OS.

---

## Option B — Self-Hosted LiveKit + Embedded TURN on a Linux VPS

Requirements: Linux host with a public IPv4 (2 vCPU / 4 GB RAM handles dozens of concurrent calls) and Docker Compose.

1. Create two DNS `A` records pointing to the server IP:
   - `calls.betterwaymortgages.ae`
   - `turn.betterwaymortgages.ae`
2. Open firewall ports:
   - `80/tcp`, `443/tcp` (ACME TLS + LiveKit WSS + TURN/TLS)
   - `7881/tcp` (WebRTC ICE over TCP fallback)
   - `3478/udp` (STUN / TURN UDP)
   - `50000-60000/udp` (WebRTC media)
3. Copy this `deploy/livekit/` directory to the server and run:
   ```bash
   chmod +x setup.sh
   ./setup.sh calls.betterwaymortgages.ae turn.betterwaymortgages.ae
   docker compose up -d
   ```
4. Copy the printed `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` into the server's variables, as in option A, step 3.
