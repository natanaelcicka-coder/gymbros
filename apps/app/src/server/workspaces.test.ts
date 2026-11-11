import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = { auth: { getClaims: vi.fn() }, rpc: vi.fn() };
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));

const { getWorkspaces } = await import('./workspaces');

describe('getWorkspaces', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sin sesión devuelve null y no llama a la RPC', async () => {
    client.auth.getClaims.mockResolvedValue({ data: null });
    expect(await getWorkspaces()).toBeNull();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('si la RPC falla hace throw: no se confunde con "sin perfil"', async () => {
    client.auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u' } } });
    client.rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } });
    await expect(getWorkspaces()).rejects.toThrow('my_workspaces failed: 57014');
  });

  it('con sesión devuelve lo que trae la RPC', async () => {
    client.auth.getClaims.mockResolvedValue({ data: { claims: { sub: 'u' } } });
    client.rpc.mockResolvedValue({ data: { has_profile: true }, error: null });
    expect(await getWorkspaces()).toEqual({ has_profile: true });
  });
});
