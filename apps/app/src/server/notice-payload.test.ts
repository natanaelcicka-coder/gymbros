import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({ readStaffText: (v: unknown) => (v === 'v1:cifrado' ? 'Revisar el cobro' : v) }));

const { revealNoticePayload } = await import('./notice-payload');

describe('revealNoticePayload', () => {
  it('descifra el motivo del acceso de soporte y deja el resto igual', () => {
    const row = { id: '1', template: 'support_access.v1', payload: { minutes: 10, reason: 'v1:cifrado' } };
    expect(revealNoticePayload(row)).toEqual({ ...row, payload: { minutes: 10, reason: 'Revisar el cobro' } });
  });

  it('no toca otros avisos ni un payload vacío', () => {
    const other = { template: 'badge_earned.v1', payload: { reason: 'v1:cifrado' } };
    expect(revealNoticePayload(other)).toBe(other);
    const empty = { template: 'support_access.v1', payload: null };
    expect(revealNoticePayload(empty)).toBe(empty);
  });
});
