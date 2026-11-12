import * as Sentry from '@sentry/nextjs';
import { sentryPrivacy } from '@gymbros/core/sentry';

// Los errores salen por /monitoring (mismo dominio): el CSP no abre terceros y los bloqueadores no lo cortan.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV,
  ...sentryPrivacy,
});
