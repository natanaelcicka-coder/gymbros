import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = { rpc: vi.fn() };
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
// Sin config de vitest el alias @/ no resuelve: se apunta al módulo real.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

const { saveOptionAction } = await import('./roadmap');

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ title: 'Clases grupales', reason: 'carga inicial', ...values }))
    data.set(key, value);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  client.rpc.mockResolvedValue({ data: 'x', error: null });
});

describe('saveOptionAction', () => {
  it('rechaza un id que no es uuid sin llamar a la base', async () => {
    const state = await saveOptionAction({}, form({ id: 'no-es-uuid' }));
    expect(state.error).toBe('La opción no es válida.');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('rechaza un motivo corto', async () => {
    const state = await saveOptionAction({}, form({ reason: 'abc' }));
    expect(state.error).toMatch(/motivo/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('sin id crea: vacíos viajan como null y el checkbox sin marcar es inactiva', async () => {
    const state = await saveOptionAction({}, form({ id: '', description: '  ' }));
    expect(state.ok).toBe('Opción creada.');
    expect(client.rpc).toHaveBeenCalledWith('admin_save_roadmap_option', {
      p_id: null,
      p_title: 'Clases grupales',
      p_description: null,
      p_active: false,
      p_reason: 'cifrado:staff_text:carga inicial',
    });
  });

  it('traduce ROADMAP_FULL', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ROADMAP_FULL' } });
    const state = await saveOptionAction({}, form({ active: 'on' }));
    expect(state.error).toBe('Ya hay 8 opciones activas. Desactivá una antes de sumar otra.');
  });
});
