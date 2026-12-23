# Hikvision door fingerprint relay

Connects the office's Hikvision biometric door terminal to Betterway OS attendance
(`POST /api/v1/attendance/hikvision`). It runs on a PC on the office network.

## Setup (about 5 minutes, on the reception PC)

1. Make each employee's Hikvision **Employee No** match their OS employee code (`BW-001`, `BW-002` and so on, shown in
   *Team & HR 360°* and *Staff Accounts*).
2. On the terminal, turn on ISAPI HTTP/JSON (`Configuration → Network → Advanced Settings → Integration Protocol`).
3. Set the variables and start the relay:
   ```powershell
   $env:HIKVISION_HOST="http://<address of the door terminal>"
   $env:HIKVISION_USER="admin"
   $env:HIKVISION_PASS="<device-password>"
   $env:BW_OS_HIKVISION_URL="https://os.betterwaymortgages.ae/api/v1/attendance/hikvision"
   $env:BW_HIKVISION_HMAC_SECRET="<same value as BW_HIKVISION_HMAC_SECRET on the OS>"
   node tools/hikvision-relay/index.mjs
   ```

Optional: `HIKVISION_SERIAL` (the terminal's serial number) and `HIKVISION_POLL_MS` (how often it asks the terminal, 15 seconds
if not set, 2 seconds to 5 minutes). The relay refuses to send to an address that is not HTTPS. Keep the PC on, and start the relay
with Windows (Task Scheduler). The terminal's password stays on this PC only.

The first fingerprint unlock of the day records `CHECK_IN` and posts a check-in card to `#attendance-checkin` in
Betterway Inside. Later unlocks the same day record `DOOR_REENTRY`, not a check-out.
