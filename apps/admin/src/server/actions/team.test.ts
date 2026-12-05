import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = {
  auth: { mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() } },
  rpc: vi.fn(),
};
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/server/reauth', () => import('../reauth'));

const { setPlatformStaffAction } = await import('./team');

const form = (codigo = '123456') => {
  const data = new FormData();
  data.set('userId', '11111111-1111-4111-8111-111111111111');
  data.set('role', 'superadmin');
  data.set('active', 'on');
  data.set('codigo', codigo);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  client.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  client.rpc.mockResolvedValue({ data: null, error: null });
});

describe('setPlatformStaffAction: reautenticación con TOTP', () => {
  it('sin código, o con uno que no verifica, no da el rol', async () => {
    expect((await setPlatformStaffAction({}, form(''))).error).toMatch(/6 números/);
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await setPlatformStaffAction({}, form())).error).toMatch(/código no es válido/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('con el código bien, llama a la RPC', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    expect(await setPlatformStaffAction({}, form())).toEqual({ ok: true });
    expect(client.rpc).toHaveBeenCalledWith('admin_set_platform_staff', {
      p_user_id: '11111111-1111-4111-8111-111111111111',
      p_role: 'superadmin',
      p_active: true,
    });
  });

  it('a una cuenta sin segundo factor, o un UUID que no existe, le explica qué revisar', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVALID_INPUT', details: 'no_mfa' } });
    expect((await setPlatformStaffAction({}, form())).error).toMatch(/No encontramos una cuenta con ese UUID/);
    client.rpc.mockResolvedValue({ data: null, error: { code: '23503', message: 'fk', details: '' } });
    expect((await setPlatformStaffAction({}, form())).error).toBe('No encontramos esa cuenta. Revisá el UUID.');
  });
});
