import type { Metadata, Viewport } from 'next';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export const metadata: Metadata = {
  title: 'Betterway Inside — Internal WhatsApp, Lead Vault, External Lines & Cloud PBX',
  description:
    'Standalone Betterway Mortgages LLC internal messaging workspace with Confidential Lead Vault, integrated Cloud PBX extensions, browser WebRTC softphone, and unified 2-way WhatsApp Business & SMS external lines.',
  applicationName: 'Betterway Inside',
  manifest: '/inside/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Betterway Inside',
  },
  icons: {
    icon: [
      { url: '/brand/betterway-favicon.svg', type: 'image/svg+xml' },
      { url: '/brand/betterway-app-icon-dark-squircle-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/brand/betterway-app-icon-dark-squircle-512x512.png', sizes: '512x512', type: 'image/png' }],
  },
};

export default function InsideStandaloneLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
