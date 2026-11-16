import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const redirect = vi.fn((to: string) => {
  throw new Error(`redirect:${to}`);
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { cancelTransferAction, requestTransferAction, resolveTransferAction } = await import('./transfers');

const FROM = '11111111-1111-4111-8111-111111111111';
const TO = '22222222-2222-4222-8222-222222222222';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const TRANSFER = '44444444-4444-4444-8444-444444444444';

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
const fail = (code: string) => ({ data: null, error: { code: 'P0001', message: code } });

describe('pase de socios entre gimnasios de la cadena', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
  });

  it('sin destino, o con el mismo gimnasio, no llega a la base', async () => {
    const base = { gymId: FROM, slug: 'iron', memberId: MEMBER };
    expect((await requestTransferAction({}, form(base))).error).toBeDefined();
    expect((await requestTransferAction({}, form({ ...base, toGymId: FROM }))).error).toBeDefined();
    expect((await requestTransferAction({}, form({ ...base, toGymId: TO, slug: '../x' }))).error).toBeDefined();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('la casilla "El socio lo pidió" viaja como p_staff_declared', async () => {
    rpc.mockResolvedValue({ data: { transfer_id: TRANSFER, status: 'completed' }, error: null });
    const res = await requestTransferAction(
      {},
      form({ gymId: FROM, slug: 'iron', memberId: MEMBER, toGymId: TO, staffDeclared: 'on' }),
    );
    expect(rpc).toHaveBeenLastCalledWith('request_member_transfer', {
      p_from_gym_id: FROM,
      p_member_id: MEMBER,
      p_to_gym_id: TO,
      p_staff_declared: true,
    });
    expect(res).toEqual({ status: 'completed', transferId: TRANSFER, toGymId: TO });

    await requestTransferAction({}, form({ gymId: FROM, slug: 'iron', memberId: MEMBER, toGymId: TO }));
    expect(rpc).toHaveBeenLastCalledWith(
      'request_member_transfer',
      expect.objectContaining({ p_staff_declared: false }),
    );
  });

  it('los errores de la base se explican en el contexto del pase', async () => {
    const fields = { gymId: FROM, slug: 'iron', memberId: MEMBER, toGymId: TO };
    rpc.mockResolvedValue(fail('ALREADY_EXISTS'));
    expect((await requestTransferAction({}, form(fields))).error).toMatch(/pase pendiente/);
    rpc.mockResolvedValue(fail('HAS_ACTIVE_MEMBERSHIP'));
    expect((await requestTransferAction({}, form(fields))).error).toMatch(/antes de pasarlo/);
    rpc.mockResolvedValue(fail('CONSENT_REQUIRED'));
    expect((await requestTransferAction({}, form(fields))).error).toMatch(/pidió el pase/);
  });

  it('cancelar devuelve qué pase se canceló', async () => {
    expect(await cancelTransferAction({}, form({ transferId: TRANSFER, slug: 'iron' }))).toEqual({
      cancelledId: TRANSFER,
    });
    expect(rpc).toHaveBeenLastCalledWith('cancel_member_transfer', { p_transfer_id: TRANSFER });
  });

  it('al aceptar, el socio va al carnet del gimnasio nuevo; al rechazar se queda', async () => {
    rpc.mockResolvedValue({ data: { status: 'completed', to_slug: 'iron-centro' }, error: null });
    await expect(resolveTransferAction({}, form({ transferId: TRANSFER, accept: 'true' }))).rejects.toThrow(
      'redirect:/g/iron-centro',
    );
    expect(rpc).toHaveBeenLastCalledWith('resolve_member_transfer', { p_transfer_id: TRANSFER, p_accept: true });

    rpc.mockResolvedValue({ data: { status: 'rejected' }, error: null });
    expect(await resolveTransferAction({}, form({ transferId: TRANSFER, accept: 'false' }))).toEqual({});
    expect(rpc).toHaveBeenLastCalledWith('resolve_member_transfer', { p_transfer_id: TRANSFER, p_accept: false });
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('un slug raro en la respuesta no arma una ruta', async () => {
    rpc.mockResolvedValue({ data: { status: 'completed', to_slug: '//evil.com' }, error: null });
    expect(await resolveTransferAction({}, form({ transferId: TRANSFER, accept: 'true' }))).toEqual({});
    expect(redirect).not.toHaveBeenCalled();
  });

  it('con un gimnasio suspendido, el socio ve un texto para él y no el del staff', async () => {
    rpc.mockResolvedValue(fail('GYM_NOT_WRITABLE'));
    const { error } = await resolveTransferAction({}, form({ transferId: TRANSFER, accept: 'true' }));
    expect(error).toMatch(/Consultá en recepción/);
    expect(error).not.toMatch(/Podés ver los datos/);
  });
});
