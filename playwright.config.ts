// E2E (T51) contra Supabase local + `next start`. Antes: `supabase start` y `pnpm build`.
// Las variables salen de apps/*/.env.local (las arma probar-local.cmd o el CI).
import { defineConfig, devices } from '@playwright/test';

const pnpm = 'npx -y pnpm@10.34.9';
// Mismos puertos que e2e/ayuda.ts: se corren cuando 3000 y 3001 los ocupa `next dev`.
const appPort = process.env.E2E_APP_PORT ?? '3000';
const adminPort = process.env.E2E_ADMIN_PORT ?? '3001';

export default defineConfig({
  testDir: 'e2e',
  // Los recorridos comparten la base local: uno a la vez.
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node e2e/cf-access-falso.mjs',
      url: 'http://127.0.0.1:3999/cdn-cgi/access/certs',
      reuseExistingServer: false,
    },
    {
      command: `${pnpm} --filter @gymbros/app exec next start --port ${appPort}`,
      url: `http://localhost:${appPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `${pnpm} --filter @gymbros/admin exec next start --port ${adminPort}`,
      url: `http://localhost:${adminPort}/robots.txt`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { CF_ACCESS_TEAM_DOMAIN: 'http://127.0.0.1:3999', CF_ACCESS_AUD: 'e2e' },
    },
  ],
});
