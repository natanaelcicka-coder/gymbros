import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';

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
  // El apto físico (≤ 4 MB) se sube en una Server Action; Vercel rechaza cuerpos de más de 4,5 MB.
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  // El PDF de Reportes lee la tipografía y el logo del disco: sin esto no viajan al deploy.
  outputFileTracingIncludes: {
    // Los corchetes van escapados: la clave es un glob de picomatch.
    '/panel/\\[slug\\]/reportes/pdf': ['./src/fonts/*.ttf', './public/brand/asset-1.svg'],
  },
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

// Con SENTRY_AUTH_TOKEN, SENTRY_ORG y SENTRY_PROJECT sube los source maps (y los borra del deploy).
export default withSentryConfig(nextConfig, {
  tunnelRoute: '/monitoring',
  silent: !process.env.CI,
  widenClientFileUpload: true,
  telemetry: false,
});
