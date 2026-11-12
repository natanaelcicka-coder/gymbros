// /monitoring se reescribe acá (withSentryConfig). Reenvía a Sentry solo envíos de nuestro DSN y sin cookies.
export { POST } from '@sentry/nextjs/tunnel';
