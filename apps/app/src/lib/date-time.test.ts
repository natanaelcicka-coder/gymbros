import { describe, expect, it } from 'vitest';
import { formatDateTime } from './date-time';

describe('formatDateTime', () => {
  it('muestra la hora de Buenos Aires aunque el servidor esté en UTC', () => {
    const text = formatDateTime('2026-11-12T00:30:00Z');
    expect(text).toContain('11/11/2026');
    expect(text).toContain('21:30');
  });
});
