import { describe, expect, it } from 'vitest';
import { isPublic } from './proxy';

describe('isPublic', () => {
  it('deja pasar sin sesión al worker interno (se autentica con CRON_SECRET)', () => {
    expect(isPublic('/api/internal/deliveries')).toBe(true);
  });

  it('no abre ninguna otra ruta', () => {
    for (const path of ['/api', '/api/internal', '/api/internalx/deliveries', '/api/otra', '/panel', '/inicio']) {
      expect(isPublic(path), path).toBe(false);
    }
  });
});
