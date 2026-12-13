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
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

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
    expect(client.rpc).toHaveBeenCalledWith(
      'admin_set_gym_status',
      expect.objectContaining({ p_status: 'suspended', p_reason: 'cifrado:staff_text:Pidió la baja' }),
    );
    expect(state.error).toBe('Tu rol no puede hacer esta acción.');
  });
});

describe('gymAction: cambio de plan', () => {
  const planForm = () => {
    const data = form();
    data.set('tipo', 'plan');
    data.delete('estado');
    data.set('plan', 'estandar');
    return data;
  };

  it('avisa si se quitó el precio especial y si quedó pasado del límite', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    client.rpc.mockResolvedValue({ data: { over_limit: false, price_override_cleared: false }, error: null });
    expect((await gymAction({}, planForm())).ok).toBe('Listo.');
    client.rpc.mockResolvedValue({ data: { over_limit: false, price_override_cleared: true }, error: null });
    expect((await gymAction({}, planForm())).ok).toBe(
      'Plan cambiado. Se quitó el precio especial: ahora rige el precio de lista del plan nuevo.',
    );
    client.rpc.mockResolvedValue({ data: { over_limit: true, price_override_cleared: true }, error: null });
    expect((await gymAction({}, planForm())).ok).toBe(
      'Plan cambiado. Se quitó el precio especial: ahora rige el precio de lista del plan nuevo. Ojo: el gimnasio tiene más socios activos que el límite nuevo.',
    );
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
      p_reason: 'cifrado:staff_text:Pidió la baja',
    });
    expect((await gymAction({}, betaForm(false))).ok).toMatch(/salió del grupo beta/);
    expect(client.rpc).toHaveBeenLastCalledWith(
      'admin_set_early_access',
      expect.objectContaining({ p_enabled: false }),
    );
  });
});

describe('gymAction: cortesía', () => {
  const gymId = '11111111-1111-4111-8111-111111111111';
  // Sin motivo: es la única acción que no lo pide.
  const courtesyForm = (fecha: string) => {
    const data = form();
    data.set('tipo', 'cortesia');
    data.delete('estado');
    data.delete('motivo');
    data.set('fecha', fecha);
    return data;
  };

  beforeEach(() => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
  });

  it('sin motivo, guarda la fecha y dice hasta cuándo', async () => {
    client.rpc.mockResolvedValue({
      data: { courtesy_until: '2026-12-31', plan_name: 'Max', open_invoices: 0 },
      error: null,
    });
    const state = await gymAction({}, courtesyForm('2026-12-31'));
    expect(client.rpc).toHaveBeenCalledWith('admin_set_gym_courtesy', { p_gym_id: gymId, p_until: '2026-12-31' });
    expect(state.ok).toBe('Cortesía guardada: tiene el plan Max hasta el 31/12/2026. No se le cobra mientras dure.');
  });

  it('avisa si ya hay facturas emitidas que tocan esas fechas', async () => {
    client.rpc.mockResolvedValue({
      data: { courtesy_until: '2026-12-31', plan_name: 'Max', open_invoices: 2 },
      error: null,
    });
    expect((await gymAction({}, courtesyForm('2026-12-31'))).ok).toBe(
      'Cortesía guardada: tiene el plan Max hasta el 31/12/2026. No se le cobra mientras dure. Ojo: ya tiene 2 factura(s) emitida(s) que tocan esas fechas; no se anulan solas.',
    );
  });

  it('la fecha vacía la quita', async () => {
    client.rpc.mockResolvedValue({ data: { courtesy_until: null }, error: null });
    const state = await gymAction({}, courtesyForm(''));
    expect(client.rpc).toHaveBeenCalledWith('admin_set_gym_courtesy', { p_gym_id: gymId, p_until: null });
    expect(state.ok).toBe('Se quitó la cortesía. Ya está de nuevo en su plan.');
  });

  it('una fecha mal escrita no gasta el código ni llega a la RPC', async () => {
    expect((await gymAction({}, courtesyForm('31/12/2026'))).error).toBe('Revisá la fecha.');
    expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('si el código no verifica, no llama a la RPC', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await gymAction({}, courtesyForm('2026-12-31'))).error).toMatch(/código no es válido/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('los errores de la base salen con el texto de la cortesía', async () => {
    const fail = async (code: string) => {
      client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: code } });
      return (await gymAction({}, courtesyForm('2026-12-31'))).error;
    };
    expect(await fail('INVALID_INPUT')).toBe('Elegí una fecha entre hoy y dentro de un año.');
    expect(await fail('GYM_NOT_WRITABLE')).toBe('Ese gimnasio está suspendido o cerrado.');
    expect(await fail('GYM_IN_TRIAL')).toBe(
      'Ese gimnasio está en prueba. La cortesía es para cuando ya eligió su plan.',
    );
    // Esos textos son solo de la cortesía: las otras acciones siguen con el genérico.
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVALID_INPUT' } });
    expect((await gymAction({}, form())).error).toBe('Revisá los datos.');
  });

  it('los otros tipos siguen exigiendo motivo y no gastan el código sin él', async () => {
    const data = form();
    data.delete('motivo');
    expect((await gymAction({}, data)).error).toBe('El motivo necesita al menos 5 caracteres.');
    data.set('motivo', '  no ');
    expect((await gymAction({}, data)).error).toBe('El motivo necesita al menos 5 caracteres.');
    expect(client.auth.mfa.challengeAndVerify).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
