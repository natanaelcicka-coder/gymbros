import { beforeEach, describe, expect, it, vi } from 'vitest';

const PLAN = '33333333-3333-4333-8333-333333333333';
const rpc = vi.fn();
const plans = { data: [{ id: PLAN, name: 'Mensual' }] };
const query = { select: () => query, eq: () => query, then: (ok: (v: typeof plans) => void) => ok(plans) };
vi.mock('@gymbros/crypto', () => ({
  // "x" hace de teléfono/email que no se puede normalizar.
  protectPhone: (v: string) => {
    if (v === 'x') throw new Error('bad');
    return { encrypted: 'e', hmac: 'a'.repeat(64), hint: '5555' };
  },
  protectEmail: (v: string) => ({ encrypted: 'e', hmac: 'b'.repeat(64), hint: v.slice(0, 1) }),
  rethrowConfigError: () => {},
}));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc, from: () => query }) }));

const { previewImportAction } = await import('./imports');

const GYM = '11111111-1111-4111-8111-111111111111';

function form(bytes: BlobPart) {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('file', new File([bytes], 'socios.csv'));
  data.set('mapName', 'nombre');
  data.set('mapPhone', 'telefono');
  data.set('mapPlan', 'plan');
  data.set('mapPaidUntil', 'hasta');
  return data;
}

const sentRows = () => rpc.mock.calls[0]![1].p_rows as { display_name: string; next_due_date: string | null }[];

describe('previewImportAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockImplementation(async (_name, args: { p_rows: { row: number }[] }) => ({
      data: args.p_rows.map((r) => ({ row: r.row, errors: [], dup_in_file_rows: [], existing_member_id: null })),
      error: null,
    }));
  });

  it('entiende las fechas que escribe Excel y rechaza las que no existen', async () => {
    const dates = ['5/1/2027', '05/01/27', '31/02/2026', '2026-12-31', '', '29/02/2028', '29/02/2027'];
    const csv = `nombre;telefono;plan;hasta\n${dates.map((d) => `Ana;11 5555 5555;Mensual;${d}`).join('\n')}\n`;
    const state = await previewImportAction({}, form(csv));

    expect(sentRows().map((r) => r.next_due_date)).toEqual([
      '2027-01-05',
      '2027-01-05',
      null,
      '2026-12-31',
      null,
      '2028-02-29',
      null,
    ]);
    // La fecha vacía no es un error; las inexistentes sí, y la vista previa lo dice.
    expect(state.preview!.map((r) => r.errors)).toEqual([[], [], ['fecha'], [], [], [], ['fecha']]);
  });

  it('marca el plan que no existe y el teléfono que no se entiende', async () => {
    const csv = 'nombre;telefono;plan;hasta\nAna;x;Anual;\nBeto;11 5555 5555;mensual ;\n';
    const state = await previewImportAction({}, form(csv));
    expect(state.preview!.map((r) => r.errors)).toEqual([['telefono', 'plan'], []]);
  });

  it('lee un CSV de Excel en Windows-1252 sin romper los acentos', async () => {
    // latin1 coincide con cp1252 en é (0xE9) y ñ (0xF1): bytes que no son UTF-8 válido.
    await previewImportAction({}, form(Buffer.from('nombre;telefono;plan;hasta\nJosé Muñoz;1;;\n', 'latin1')));
    expect(sentRows()[0]!.display_name).toBe('José Muñoz');
  });

  it('sigue leyendo UTF-8 con BOM', async () => {
    await previewImportAction({}, form('\uFEFFnombre;telefono;plan;hasta\nJosé Muñoz;1;;\n'));
    expect(sentRows()[0]!.display_name).toBe('José Muñoz');
  });
});
