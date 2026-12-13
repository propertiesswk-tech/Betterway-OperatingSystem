# Betterway Inside (Android)

Native app for team chat, client WhatsApp, Cloud PBX calling, assigned leads (masked or unmasked, with remarks) and
the daily activity log. It signs in with the same account as Betterway OS and uses the same `/api/v1` server, with
live updates through the server's realtime topic. The Cloud PBX balance is never shown.

Tabs: Chats, WhatsApp, Phone, Leads, My day. The launch screen is full-screen (`assets/splash.png`, cover mode) and
Android runs edge-to-edge.

```bash
cd inside-mobile && npm install && npx expo start
```

Store builds use EAS (`eas build -p android`). Bundle id: `com.betterwaymortgages.inside`.
Set `EXPO_PUBLIC_API_URL` to use a staging server. Shared files in `src/lib` (`api`, `config`, `live`, `use-api`,
`format`, `channels`, `secure`, `server-trust`) are copies of `mobile/src/lib`; keep them in step.
