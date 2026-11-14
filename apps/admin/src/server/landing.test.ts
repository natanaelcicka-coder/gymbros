import { LANDING_DEFAULT, type LandingContent } from '@gymbros/core';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { publishLanding } = await import('./landing');

const USED = '11111111-1111-4111-8111-111111111111.jpg';
const OLD = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
const NEW = new Date().toISOString();

const TABLES: Record<string, unknown[]> = {
  saas_plans: [
    {
      code: 'plus',
      name: 'Plus',
      monthly_price: '100000.00',
      max_active_members: 599,
      max_staff: 15,
      max_csv_exports_per_day: 30,
    },
    {
      code: 'max',
      name: 'Max',
      monthly_price: '130000.00',
      max_active_members: null,
      max_staff: null,
      max_csv_exports_per_day: null,
    },
  ],
  saas_features: [
    { code: 'csv_export', label: 'Exportar a CSV' },
    { code: 'multi_branch', label: 'Sedes adicionales' },
  ],
  saas_plan_features: [
    { plan_code: 'plus', feature: 'csv_export', enabled: true },
    { plan_code: 'max', feature: 'csv_export', enabled: true },
    { plan_code: 'max', feature: 'multi_branch', enabled: true },
  ],
};

function fakeSupabase(tables = TABLES) {
  // Cada consulta es "thenable" y también acepta .order(): así sirve con y sin orden.
  const query = (table: string) => {
    const result = { data: tables[table] ?? [], error: null };
    return { order: async () => result, then: (resolve: (r: typeof result) => unknown) => resolve(result) };
  };
  const bucket = {
    upload: vi.fn().mockResolvedValue({ error: null }),
    list: vi.fn().mockResolvedValue({
      data: [
        { name: USED, created_at: OLD },
        { name: 'vieja-sin-usar.jpg', created_at: OLD },
        { name: 'nueva-sin-usar.jpg', created_at: NEW },
      ],
    }),
    remove: vi.fn().mockResolvedValue({ error: null }),
  };
  const supabase = {
    from: (table: string) => ({ select: () => query(table) }),
    storage: { from: () => bucket },
    rpc: vi.fn().mockResolvedValue({ error: null }),
  };
  return { supabase, bucket };
}

describe('publishLanding', () => {
  it('borra solo las fotos viejas que no usa nadie', async () => {
    const { supabase, bucket } = fakeSupabase();
    const content = { ...LANDING_DEFAULT, hero: { ...LANDING_DEFAULT.hero, image: `img/${USED}` } };

    await publishLanding(supabase as never, content);

    expect(bucket.remove).toHaveBeenCalledTimes(1);
    expect(bucket.remove).toHaveBeenCalledWith(['img/vieja-sin-usar.jpg']);
  });

  it('pone "Próximamente" por código y saca lo que ya está incluido', async () => {
    const { supabase } = fakeSupabase();
    const content: LandingContent = {
      ...LANDING_DEFAULT,
      pricing: {
        ...LANDING_DEFAULT.pricing,
        comingSoon: { plus: ['Clases con cupo'], max: ['Alertas de caja', 'Sedes adicionales'] },
      },
    };

    const full = await publishLanding(supabase as never, content);

    const [plus, max] = full.pricing.plans;
    expect(plus).toMatchObject({ code: 'plus', comingSoon: ['Clases con cupo'] });
    expect(max!.includes).toContain('Sedes adicionales');
    // Ya está en includes: sale sola de "Próximamente".
    expect(max!.comingSoon).toEqual(['Alertas de caja']);
  });

  it('si un plan no entra en la landing, avisa en español y no publica', async () => {
    // 5 de base + equipo + 25 funciones = 31 renglones: uno más que el tope del esquema.
    const many = Array.from({ length: 25 }, (_, i) => ({ code: `extra_${i}`, label: `Función ${i}` }));
    const { supabase, bucket } = fakeSupabase({
      ...TABLES,
      saas_features: many,
      saas_plan_features: many.map((f) => ({ plan_code: 'plus', feature: f.code, enabled: true })),
    });

    await expect(publishLanding(supabase as never, LANDING_DEFAULT)).rejects.toThrow(
      'Un plan tiene demasiados renglones para la landing.',
    );
    expect(bucket.upload).not.toHaveBeenCalled();

    // Otro dato de un plan que no valida (un nombre larguísimo): mensaje claro, nunca el de Zod.
    const longName = fakeSupabase({
      ...TABLES,
      saas_plans: [{ ...(TABLES.saas_plans![0] as object), name: 'x'.repeat(41) }],
    });
    await expect(publishLanding(longName.supabase as never, LANDING_DEFAULT)).rejects.toThrow(
      /^No pudimos armar la landing con los planes actuales\./,
    );
  });
});
