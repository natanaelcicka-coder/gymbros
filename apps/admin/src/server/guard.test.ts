import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('react', () => ({ cache: (fn: unknown) => fn })); // sin cache: cada test vuelve a preguntar
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { requirePlatformStaff } = await import('./guard');

beforeEach(() => vi.clearAllMocks());

describe('requirePlatformStaff', () => {
  it.each([
    ['sin rol de plataforma', { platform_role: null, aal: 'aal2' }],
    ['sin perfil', null],
    ['con rol pero sin segundo factor (aal1)', { platform_role: 'superadmin', aal: 'aal1' }],
  ])('%s → 404', async (_case, workspace) => {
    rpc.mockResolvedValue({ data: workspace, error: null });
    await expect(requirePlatformStaff()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('si my_workspaces falla, lanza (error.tsx y Sentry) en vez de responder 404', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST002', message: 'no se pudo conectar' } });
    // Solo el código: el mensaje crudo de la base no viaja en el error.
    await expect(requirePlatformStaff()).rejects.toThrow(/^my_workspaces failed: PGRST002$/);
  });

  it('con rol y aal2 devuelve el rol', async () => {
    rpc.mockResolvedValue({ data: { platform_role: 'support', aal: 'aal2' }, error: null });
    expect((await requirePlatformStaff()).platformRole).toBe('support');
  });
});
