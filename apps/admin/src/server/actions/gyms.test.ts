import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = {
  auth: { mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() } },
  rpc: vi.fn(),
};
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta al módulo real.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('server-only', () => ({}));
vi.mock('@/server/reauth', () => import('../reauth'));

const { gymAction } = await import('./gyms');

const form = () => {
  const data = new FormData();
  data.set('tipo', 'estado');
  data.set('gymId', '11111111-1111-4111-8111-111111111111');
  data.set('motivo', 'Pidió la baja');
  data.set('codigo', '123456');
  data.set('estado', 'suspended');
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  client.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  client.rpc.mockResolvedValue({ data: null, error: null });
});

describe('gymAction: reautenticación con TOTP', () => {
  it('si el código no verifica, no llama a la RPC', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    const state = await gymAction({}, form());
    expect(state.error).toMatch(/código no es válido/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('sin factor verificado, no llama a la RPC', async () => {
    client.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [] }, error: null });
    const state = await gymAction({}, form());
    expect(state.error).toMatch(/segundo factor/);
    expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('con el código bien, llama a la RPC y traduce su error sin mostrar el código', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FORBIDDEN', details: '' } });
    const state = await gymAction({}, form());
    expect(client.rpc).toHaveBeenCalledWith('admin_set_gym_status', expect.objectContaining({ p_status: 'suspended' }));
    expect(state.error).toBe('Tu rol no puede hacer esta acción.');
  });
});

describe('gymAction: grupo beta', () => {
  const betaForm = (checked: boolean) => {
    const data = form();
    data.set('tipo', 'beta');
    data.delete('estado');
    if (checked) data.set('beta', 'on');
    return data;
  };

  it('el checkbox marcado lo suma y sin marcar lo saca', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    expect((await gymAction({}, betaForm(true))).ok).toMatch(/está en el grupo beta/);
    expect(client.rpc).toHaveBeenLastCalledWith('admin_set_early_access', {
      p_gym_id: '11111111-1111-4111-8111-111111111111',
      p_enabled: true,
      p_reason: 'Pidió la baja',
    });
    expect((await gymAction({}, betaForm(false))).ok).toMatch(/salió del grupo beta/);
    expect(client.rpc).toHaveBeenLastCalledWith('admin_set_early_access', expect.objectContaining({ p_enabled: false }));
  });
});
