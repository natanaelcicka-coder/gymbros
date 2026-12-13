import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = {
  auth: { mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() } },
  rpc: vi.fn(),
};
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/server/privileged/break-glass', () => ({ revealPhone: (value: string) => `claro:${value}` }));
// Sin config de vitest el alias @/ no resuelve: se apunta a los módulos reales.
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/server/reauth', () => import('../reauth'));
vi.mock('@gymbros/crypto', () => ({ encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}` }));

const { openGrantAction, revealPhoneAction } = await import('./emergency');

const GYM = '11111111-1111-4111-8111-111111111111';
const GRANT = '22222222-2222-4222-8222-222222222222';

const openForm = (codigo = '123456') => {
  const data = new FormData();
  data.set('gymId', GYM);
  data.set('minutes', '15');
  data.set('reason', 'El dueño pidió ayuda por teléfono');
  data.set('codigo', codigo);
  return data;
};

const revealForm = () => {
  const data = new FormData();
  data.set('grantId', GRANT);
  data.set('email', 'socio@example.com');
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  client.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: 'f1', status: 'verified' }] }, error: null });
  client.rpc.mockResolvedValue({ data: null, error: null });
});

describe('openGrantAction', () => {
  it('sin código, o con uno que no verifica, no abre el acceso', async () => {
    expect((await openGrantAction({}, openForm(''))).error).toMatch(/6 números/);
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: { message: 'invalid' } });
    expect((await openGrantAction({}, openForm())).error).toMatch(/código no es válido/);
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('con el código bien, abre siempre con alcance "contact" aunque llegue otro', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    const data = openForm();
    data.set('scope', 'gym_detail');
    expect(await openGrantAction({}, data)).toEqual({ ok: 'Acceso abierto.' });
    expect(client.rpc).toHaveBeenCalledWith(
      'admin_open_access_grant',
      expect.objectContaining({
        p_gym_id: GYM,
        p_data_scope: 'contact',
        p_reason: 'cifrado:staff_text:El dueño pidió ayuda por teléfono',
      }),
    );
  });

  it('si la base no ve un código reciente, pide escribirlo de nuevo', async () => {
    client.auth.mfa.challengeAndVerify.mockResolvedValue({ error: null });
    client.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'REAUTH_REQUIRED' } });
    expect((await openGrantAction({}, openForm())).error).toMatch(/código de tu autenticador/);
  });
});

describe('revealPhoneAction', () => {
  const reveal = (error: { code: string; message: string } | null, data: unknown = null) => {
    client.rpc.mockImplementation(async (name: string) =>
      name === 'admin_search_user' ? { data: { user_id: GYM }, error: null } : { data, error },
    );
    return revealPhoneAction({}, revealForm());
  };

  it('cada error de la RPC tiene su mensaje y sin error muestra el teléfono', async () => {
    expect((await reveal({ code: 'P0001', message: 'FORBIDDEN' })).error).toMatch(/Sin un acceso vigente/);
    expect((await reveal({ code: 'P0001', message: 'NOT_FOUND' })).error).toBe(
      'Ese usuario no tiene teléfono cargado.',
    );
    expect((await reveal({ code: '57014', message: 'timeout' })).error).toBe('No pudimos buscar el teléfono.');
    expect(await reveal(null, 'cifrado')).toEqual({ phone: 'claro:cifrado' });
  });
});
