#!/usr/bin/env bash
# Usage: ./setup.sh calls.betterwaymortgages.ae turn.betterwaymortgages.ae
# Writes livekit.yaml + caddy.yaml with fresh API keys and prints the env vars for Betterway OS.
set -euo pipefail

CALLS_DOMAIN="${1:?calls domain, e.g. calls.betterwaymortgages.ae}"
TURN_DOMAIN="${2:?turn domain, e.g. turn.betterwaymortgages.ae}"

cd "$(dirname "$0")"
if [ -f livekit.yaml ]; then
  echo "livekit.yaml already exists; delete it to regenerate keys." >&2
  exit 1
fi

API_KEY="APIBW$(openssl rand -hex 6)"
API_SECRET="$(openssl rand -base64 36 | tr -d '/+=' | cut -c1-44)"

sed -e "s/__TURN_DOMAIN__/$TURN_DOMAIN/g" -e "s/__API_KEY__/$API_KEY/" -e "s/__API_SECRET__/$API_SECRET/" livekit.yaml.template > livekit.yaml
sed -e "s/__CALLS_DOMAIN__/$CALLS_DOMAIN/g" -e "s/__TURN_DOMAIN__/$TURN_DOMAIN/g" caddy.yaml.template > caddy.yaml
chmod 600 livekit.yaml

cat <<EOF

Done. Configure these on Betterway OS (.env, AWS Secrets Manager BW_SECRETS_JSON, or Admin -> Integrations -> LiveKit):

  LIVEKIT_URL=wss://$CALLS_DOMAIN
  LIVEKIT_API_KEY=$API_KEY
  LIVEKIT_API_SECRET=$API_SECRET

Open these ports on the server firewall: 80/tcp, 443/tcp, 7881/tcp, 3478/udp, 50000-60000/udp
Then run: docker compose up -d
EOF
