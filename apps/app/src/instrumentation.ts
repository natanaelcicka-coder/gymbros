import * as Sentry from '@sentry/nextjs';
import { sentryPrivacy } from '@gymbros/core/sentry';

// Sin NEXT_PUBLIC_SENTRY_DSN (local, CI) Sentry queda apagado. El mismo DSN habilita el túnel /monitoring.
export function register() {
  Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, environment: process.env.VERCEL_ENV, ...sentryPrivacy });
}

export const onRequestError = Sentry.captureRequestError;
