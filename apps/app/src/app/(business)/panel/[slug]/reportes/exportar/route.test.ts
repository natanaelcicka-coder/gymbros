import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const decryptField = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@gymbros/crypto', () => ({ decryptField }));
// Sin alias @/ en vitest: los módulos reales entran por su ruta relativa.
vi.mock('@/lib/csv', () => import('../../../../../../lib/csv'));
vi.mock('@/lib/errors', () => import('../../../../../../lib/errors'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@/server/workspaces', () => ({
  getWorkspaces: async () => ({ staff: [{ slug: 'gym-norte', gym_id: 'g1', role: 'owner' }] }),
}));

const { GET } = await import('./route');

const get = (query: string, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/panel/gym-norte/reportes/exportar?${query}`, { headers }), {
    params: Promise.resolve({ slug: 'gym-norte' }),
  });

const member = {
  display_name: 'Ana',
  phone_encrypted: 'v1:tel',
  email_encrypted: null,
  status: 'active',
  joined_on: '2026-01-10',
  plan_name: 'Mensual',
  balance_due: '0.00',
  last_checkin_at: null,
};

describe('exportar socios', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: [member], error: null });
  });

  it('un teléfono que no se puede descifrar sale como "(no se pudo leer)", no vacío', async () => {
    decryptField.mockImplementation(() => {
      throw new Error('clave desconocida');
    });
    const csv = await (await get('tipo=socios')).text();
    // Teléfono ilegible; email que la ficha no tiene: vacío de verdad.
    expect(csv).toContain('Ana;(no se pudo leer);;Activo');
  });

  it('con la clave bien, sale el teléfono', async () => {
    decryptField.mockReturnValue('1155550000');
    expect(await (await get('tipo=socios')).text()).toContain('Ana;1155550000;;Activo');
  });

  it('una navegación desde otro sitio no baja la planilla ni gasta el cupo del día', async () => {
    const res = await get('tipo=socios', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['same-origin', 'none'])('desde el panel o escribiendo la dirección (%s) sí exporta', async (site) => {
    decryptField.mockReturnValue('1155550000');
    expect((await get('tipo=socios', { 'sec-fetch-site': site })).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('export_members', { p_gym_id: 'g1' });
  });
});
