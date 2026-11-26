import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { reauthenticate, totpCode } = await import('./reauth');

const mfa = { listFactors: vi.fn(), challengeAndVerify: vi.fn() };
const supabase = { auth: { mfa } } as unknown as Parameters<typeof reauthenticate>[0];

beforeEach(() => {
  vi.clearAllMocks();
  mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  mfa.challengeAndVerify.mockResolvedValue({ error: null });
});

// Decisión del dueño (26/11/2026): la reautenticación de la Admin es solo el código TOTP, nunca una llave de acceso.
describe('reauthenticate', () => {
  it('verifica el código contra el segundo factor verificado', async () => {
    expect(await reauthenticate(supabase, '123456')).toBeNull();
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'f1', code: '123456' });
  });

  it('rechaza un código que Auth no acepta', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ error: { code: 'mfa_verification_failed' } });
    expect(await reauthenticate(supabase, '123456')).toMatch(/código/);
  });

  it('sin un factor verificado no confirma nada', async () => {
    mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'unverified' }] }, error: null });
    expect(await reauthenticate(supabase, '123456')).toMatch(/segundo factor/);
    expect(mfa.challengeAndVerify).not.toHaveBeenCalled();
  });

  it('el campo del formulario solo acepta 6 números', () => {
    expect(totpCode.safeParse('123456').success).toBe(true);
    for (const bad of ['', '12345', '1234567', 'abcdef', '{"challengeId":"x"}'])
      expect(totpCode.safeParse(bad).success).toBe(false);
  });
});
