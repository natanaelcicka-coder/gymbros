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
  transpilePackages: ['@gymbros/core', '@gymbros/db', '@gymbros/ui'],
  // Las fotos de la landing (≤ 4 MB, por el tope de 4,5 MB de Vercel) llegan en una Server Action; el tope de fábrica es 1 MB.
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

// Con SENTRY_AUTH_TOKEN, SENTRY_ORG y SENTRY_PROJECT sube los source maps (y los borra del deploy).
export default withSentryConfig(nextConfig, {
  tunnelRoute: '/monitoring',
  silent: !process.env.CI,
  widenClientFileUpload: true,
  telemetry: false,
});
