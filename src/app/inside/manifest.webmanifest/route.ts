import { NextResponse } from 'next/server';

/**
 * Dedicated Standalone PWA Web App Manifest for Betterway Inside (`/inside`).
 * Lets every team member install "Betterway Inside" as its own independent app on
 * macOS, Windows, iOS, and Android completely separate from the full `/os` ERP shell.
 */
export function GET() {
  const manifest = {
    id: '/inside',
    name: 'Betterway Inside',
    short_name: 'BW Inside',
    description:
      'Betterway Mortgages Standalone Internal Messaging, Confidential Lead Vault, External Client Lines (WhatsApp Business & SMS) & Integrated Cloud PBX Extensions.',
    start_url: '/inside',
    scope: '/inside',
    display: 'standalone',
    display_override: ['window-controls-overlay', 'standalone'],
    orientation: 'any',
    background_color: '#070E1A',
    theme_color: '#070E1A',
    categories: ['communication', 'business', 'productivity'],
    icons: [
      {
        src: '/brand/betterway-app-icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/brand/betterway-app-icon-dark-squircle-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/brand/betterway-icon-4k-transparent.png',
        sizes: '1024x1024',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      { name: 'Team Chats', url: '/inside?view=chats', description: 'Internal Messaging & Channels' },
      { name: 'Lead Vault', url: '/inside?view=vault', description: 'Confidential Masked Lead Vault' },
      { name: 'External Lines', url: '/inside?view=external', description: 'WhatsApp Business & SMS' },
      { name: 'Office Phone', url: '/inside?view=phone', description: 'Cloud PBX Extensions & Dialpad' },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
