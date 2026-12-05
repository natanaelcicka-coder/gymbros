import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = { rpc: vi.fn() };
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));

const { GET } = await import('./route');
const get = (query: string) => GET(new Request(`https://admin.test/facturacion/exportar${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  client.rpc.mockResolvedValue({ data: [], error: null });
});

describe('facturacion/exportar: filtros', () => {
  it('rechaza con 400 un filtro que no existe, sin llamar a la base', async () => {
    expect((await get('?estado=todo')).status).toBe(400);
    expect((await get('?vencidas=si')).status).toBe(400);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('sin filtros, o con los de la página, exporta', async () => {
    expect((await get('')).status).toBe(200);
    expect(client.rpc).toHaveBeenLastCalledWith(
      'admin_list_saas_invoices',
      expect.objectContaining({ p_status: null, p_overdue: false }),
    );
    expect((await get('?estado=paid&vencidas=1')).status).toBe(200);
    expect(client.rpc).toHaveBeenLastCalledWith(
      'admin_list_saas_invoices',
      expect.objectContaining({ p_status: 'paid', p_overdue: true }),
    );
  });
});
