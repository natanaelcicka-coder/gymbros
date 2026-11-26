import { beforeEach, describe, expect, it, vi } from 'vitest';

const results: Record<string, { data: unknown; error: { code: string } | null }> = {};
const asked: string[] = [];
// Cada consulta es encadenable y se resuelve con el resultado de su tabla.
const query = (table: string) => {
  asked.push(table);
  const q = {
    select: () => q,
    in: () => q,
    or: (filter: string) => (asked.push(filter), q),
    order: () => q,
    then: (ok: (v: unknown) => unknown) => ok(results[table]),
  };
  return q;
};
const getWorkspaces = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: query }) }));
vi.mock('@/server/workspaces', () => ({ getWorkspaces }));
vi.mock('@/lib/gym-logo', () => ({ gymLogoUrl: (path: string | null) => (path ? `logo/${path}` : null) }));

const { getMyGyms } = await import('./athlete');

const membership = { gym_id: 'g', gym_name: 'Gym', slug: 'gym', gym_member_id: 'm' };

describe('getMyGyms', () => {
  beforeEach(() => {
    asked.length = 0;
    getWorkspaces.mockResolvedValue({ memberships: [membership] });
    results.gyms = { data: [{ id: 'g', name: 'Gym', slug: 'gym', logo_path: 'g.jpg', payment_instructions: 'Alias' }], error: null };
    results.invoice_balances = { data: [{ invoice_id: 'i', gym_member_id: 'm', status: 'open' }], error: null };
  });

  it('arma los gimnasios con sus cuotas', async () => {
    const [gym] = await getMyGyms();
    expect(gym?.payment_instructions).toBe('Alias');
    expect(gym?.logo_url).toBe('logo/g.jpg');
    expect(gym?.invoices).toHaveLength(1);
  });

  it('pide las que debe y las del último año: la base corta en 1.000 filas desde la más vieja', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-26T15:00:00Z') });
    await getMyGyms();
    vi.useRealTimers();
    expect(asked).toEqual(['gyms', 'invoice_balances', 'status.in.(open,partial),due_date.gte.2025-11-26']);
  });

  it('con invoices: false (Carnet) no pide las cuotas', async () => {
    const [gym] = await getMyGyms({ invoices: false });
    expect(asked).toEqual(['gyms']);
    expect(gym).toMatchObject({ logo_url: 'logo/g.jpg', invoices: [] });
  });

  it.each(['gyms', 'invoice_balances'])('si falla %s hace throw: no se confunde con "sin cuotas"', async (table) => {
    results[table] = { data: null, error: { code: '57014' } };
    await expect(getMyGyms()).rejects.toThrow('getMyGyms failed: 57014');
  });
});
