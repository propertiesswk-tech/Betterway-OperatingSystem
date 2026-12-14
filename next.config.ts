import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';

const cspDirectives = [
  "default-src 'self'",
  isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https://my.zadarma.com https://*.zadarma.com"
    : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://my.zadarma.com https://*.zadarma.com",
  "style-src 'self' 'unsafe-inline' https://my.zadarma.com https://*.zadarma.com",
  "img-src 'self' data: blob: https://*.supabase.co https://my.zadarma.com https://*.zadarma.com",
  "font-src 'self' data: https://my.zadarma.com https://*.zadarma.com",
  "worker-src 'self' blob:",
  // SIP & Zadarma WebRTC softphone endpoints listen on WSS/HTTPS ports; CSP host-sources without a port only match 443.
  // HuggingFace model hubs included for optional local WebGPU/WebLLM advisor runtime.
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co wss://*.betterwaymortgages.com wss://*.betterwaymortgages.com:* wss://betterway.3cx.ae:* https://betterwaymortgages.ae https://*.betterwaymortgages.com wss://*.betterwaymortgages.ae wss://*.betterwaymortgages.ae:* https://*.betterwaymortgages.ae https://my.zadarma.com https://*.zadarma.com wss://*.zadarma.com wss://*.zadarma.com:* https://*.livekit.cloud wss://*.livekit.cloud https://huggingface.co https://*.huggingface.co https://cdn-lfs.hf.co https://cdn-lfs-us-1.hf.co https://raw.githubusercontent.com",
  "media-src 'self' blob: https://*.zadarma.com https://*.supabase.co",
  "frame-src 'self' https://my.zadarma.com https://*.zadarma.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const nextConfig: NextConfig = {
  // Produces a lean self-contained `.next/standalone/server.js` bundle for AWS Amplify / ECS / App Runner deployments.
  output: 'standalone',
  outputFileTracingIncludes: {
    '/api/**': ['./public/brand/logo-horizontal-light.png'],
  },
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['exceljs', 'qrcode'],
  experimental: {
    optimizePackageImports: ['@phosphor-icons/react'],
  },
  async headers() {
    return [
      {
        // The service worker must never be served stale, or a fixed worker would not reach installed phones.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Permissions-Policy', value: 'camera=(self), display-capture=(self), geolocation=(self), microphone=(self)' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          { key: 'Content-Security-Policy', value: cspDirectives },
        ],
      },
    ];
  },
};

export default nextConfig;
