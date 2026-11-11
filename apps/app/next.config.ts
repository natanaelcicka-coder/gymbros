import type { NextConfig } from 'next';

// Encabezados fijos de seguridad. El Content-Security-Policy (con nonce) lo pone src/proxy.ts.
const securityHeaders = [
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // La "N" flotante de Next en desarrollo tapa la landing; en producción nunca aparece.
  devIndicators: false,
  transpilePackages: ['@gymbros/core', '@gymbros/crypto', '@gymbros/db', '@gymbros/ui'],
  // El apto físico se sube como archivo (≤ 5 MB) dentro de una Server Action.
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Content-Type',
            value: 'application/javascript; charset=utf-8',
          },
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
