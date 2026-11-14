import { afterEach, describe, expect, it, vi } from 'vitest';
import { envLabel } from './env-label';

function env(vercelEnv: string | undefined, nodeEnv: string) {
  vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', vercelEnv);
  vi.stubEnv('NODE_ENV', nodeEnv);
}

describe('envLabel', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('producción: sin cartel', () => {
    env('production', 'production');
    expect(envLabel()).toBeNull();
  });

  it('preview de Vercel (rama staging): STAGING', () => {
    env('preview', 'production');
    expect(envLabel()).toBe('STAGING');
  });

  it('build de producción sin la variable (next start, e2e): sin cartel', () => {
    env(undefined, 'production');
    expect(envLabel()).toBeNull();
  });

  it('next dev sin la variable: LOCAL', () => {
    env(undefined, 'development');
    expect(envLabel()).toBe('LOCAL');
  });
});
