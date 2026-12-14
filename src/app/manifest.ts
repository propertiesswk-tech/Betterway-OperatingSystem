import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Betterway Mortgages OS',
    short_name: 'Betterway OS',
    description:
      'UAE Mortgage Brokerage Operating System — 3-Bank Proposals, 12-Step Pipeline, Betterway Inside, SIP Cloud Calls, Task Follow-Ups & Attachments, Field GPS & Daily Excel Backups.',
    start_url: '/os',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    categories: ['finance', 'business', 'productivity'],
    id: '/os',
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
        src: '/brand/betterway-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      { name: 'My Tasks & Follow-Ups', url: '/os/dashboard', description: 'Live Loan Book, Tasks & Attachments' },
      { name: 'Betterway Inside', url: '/inside', description: 'Chat, WhatsApp, calls & assigned leads' },
      { name: 'Mortgage Desk', url: '/os/mortgage-desk', description: 'Proposals, eligibility & valuations' },
      { name: 'Field GPS', url: '/os/field-gps', description: 'Log GPS Mortgage Field Meetings' },
    ],
  };
}
