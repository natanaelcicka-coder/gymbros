import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const redirect = vi.fn();
const sendTemplateEmail = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@/server/email', () => ({ sendTemplateEmail }));
vi.mock('@gymbros/crypto', () => ({
  normalizeEmail: (email: string) => {
    if (!email.includes('@')) throw new Error('bad');
    return { email: email.trim().toLowerCase(), hint: 'a***@x.com' };
  },
}));

const actions = await import('./chains');

const CHAIN = '11111111-1111-4111-8111-111111111111';
const GYM = '22222222-2222-4222-8222-222222222222';
const GYM2 = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';

function form(fields: Record<string, string | string[]>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const v of Array.isArray(value) ? value : [value]) data.append(key, v);
  }
  return data;
}

describe('cadenas: server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    sendTemplateEmail.mockResolvedValue({ sent: false });
  });

  it('crear la cadena valida el nombre y lleva al panel de la cadena', async () => {
    expect(await actions.createChainAction({}, form({ gymId: GYM, name: '   ' }))).toHaveProperty('error');
    expect(await actions.createChainAction({}, form({ gymId: GYM, name: 'x'.repeat(81) }))).toHaveProperty('error');
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: CHAIN, error: null });
    await actions.createChainAction({}, form({ gymId: GYM, name: ' Iron Fit ' }));
    expect(rpc).toHaveBeenCalledWith('create_chain', { p_gym_id: GYM, p_name: 'Iron Fit' });
    expect(redirect).toHaveBeenCalledWith(`/cadena/${CHAIN}`);
  });

  it('crear la cadena sin Max muestra el error de plan', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'FEATURE_NOT_IN_PLAN' } });
    const res = await actions.createChainAction({}, form({ gymId: GYM, name: 'Iron Fit' }));
    expect(res.error).toMatch(/plan/);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('invitar por @usuario manda el usuario sin arroba y en minúsculas', async () => {
    expect(await actions.inviteGymAction({}, form({ chainId: CHAIN, slug: '@a' }))).toHaveProperty('error');
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: { gym_name: 'Norte' }, error: null });
    const res = await actions.inviteGymAction({}, form({ chainId: CHAIN, slug: ' @Iron-Norte ' }));
    expect(rpc).toHaveBeenCalledWith('invite_gym_to_chain', { p_chain_id: CHAIN, p_slug: 'iron-norte' });
    expect(res.message).toMatch(/Norte/);

    // No existe, está en Gratis o en otra cadena: un solo mensaje, sin contar cuál de las tres.
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'INVITE_NOT_POSSIBLE' } });
    expect((await actions.inviteGymAction({}, form({ chainId: CHAIN, slug: 'nadie' }))).error).toBe(
      'No se pudo invitar a ese gimnasio. Pedile a su dueño que revise su plan y que no esté en otra cadena.',
    );
  });

  it('aceptar una invitación exige elegir qué se comparte; rechazar no', async () => {
    const inviteId = GYM2;
    expect(await actions.resolveGymInviteAction({}, form({ inviteId, decision: 'accept' }))).toHaveProperty('error');
    expect(
      await actions.resolveGymInviteAction({}, form({ inviteId, decision: 'accept', shareLevel: 'todo' })),
    ).toHaveProperty('error');
    expect(rpc).not.toHaveBeenCalled();

    await actions.resolveGymInviteAction({}, form({ inviteId, decision: 'accept', shareLevel: 'members' }));
    expect(rpc).toHaveBeenLastCalledWith('resolve_chain_gym_invite', {
      p_invite_id: inviteId,
      p_accept: true,
      p_share_level: 'members',
    });
    await actions.resolveGymInviteAction({}, form({ inviteId, decision: 'reject' }));
    expect(rpc).toHaveBeenLastCalledWith('resolve_chain_gym_invite', {
      p_invite_id: inviteId,
      p_accept: false,
      p_share_level: undefined,
    });
  });

  it('salir de la cadena o cerrarla pide confirmar', async () => {
    expect(await actions.leaveChainAction({}, form({ gymId: GYM }))).toHaveProperty('error');
    expect(await actions.closeChainAction({}, form({ chainId: CHAIN }))).toHaveProperty('error');
    expect(rpc).not.toHaveBeenCalled();

    expect(await actions.leaveChainAction({}, form({ gymId: GYM, confirm: 'on' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('leave_chain', { p_gym_id: GYM });

    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'CHAIN_HOME_GYM' } });
    expect((await actions.leaveChainAction({}, form({ gymId: GYM, confirm: 'on' }))).error).toMatch(/titular/);
  });

  it('invitar gente a la cadena manda el hash del email, nunca el email', async () => {
    const base = { chainId: CHAIN, email: 'Ana@X.com', role: 'supervisor' };
    // Sin "todos" y sin gimnasios marcados no llega a la base.
    expect((await actions.inviteChainStaffAction({}, form({ ...base, access: 'some' }))).error).toMatch(/gimnasio/);
    expect((await actions.inviteChainStaffAction({}, form({ ...base, role: 'holder', access: 'all' }))).error).toBe(
      'Revisá el email y el rol.',
    );
    expect((await actions.inviteChainStaffAction({}, form({ ...base, email: 'nada', access: 'all' }))).error).toBe(
      'Revisá el email.',
    );
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockImplementation(async (fn: string) =>
      fn === 'invite_chain_staff' ? { data: 'ab'.repeat(32), error: null } : { data: { name: 'Iron' }, error: null },
    );
    const res = await actions.inviteChainStaffAction({}, form({ ...base, access: 'some', gymIds: [GYM, GYM2] }));
    const call = rpc.mock.calls.find(([fn]) => fn === 'invite_chain_staff')![1];
    expect(call).toMatchObject({ p_chain_id: CHAIN, p_role: 'supervisor', p_all_gyms: false, p_gym_ids: [GYM, GYM2] });
    expect(call.p_email_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(call)).not.toContain('ana@x.com');
    expect(res).toEqual({ ok: true, invitePath: `/cadena/aceptar/${'ab'.repeat(32)}`, inviteEmail: 'a***@x.com' });

    await actions.inviteChainStaffAction({}, form({ ...base, access: 'all', gymIds: [GYM] }));
    expect(rpc.mock.calls.filter(([fn]) => fn === 'invite_chain_staff').at(-1)![1]).toMatchObject({
      p_all_gyms: true,
      p_gym_ids: undefined,
    });
  });

  it('aceptar la invitación a la cadena solo manda un token con la forma correcta', async () => {
    for (const token of ['', 'abc', 'A'.repeat(64), `${'a'.repeat(63)}/`]) {
      expect(await actions.acceptChainStaffInviteAction({}, form({ token }))).toEqual({
        error: 'El link no es válido.',
      });
    }
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: { chain_id: CHAIN }, error: null });
    await actions.acceptChainStaffInviteAction({}, form({ token: 'c3'.repeat(32) }));
    expect(redirect).toHaveBeenCalledWith(`/cadena/${CHAIN}`);
  });

  it('aceptar la invitación a una cadena con el titular frenado lo dice sin prometer datos', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'GYM_NOT_WRITABLE' } });
    expect(await actions.acceptChainStaffInviteAction({}, form({ token: 'c3'.repeat(32) }))).toEqual({
      error: 'El gimnasio titular de esa cadena no está tomando cambios en este momento. Consultá con quien te invitó.',
    });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('cambiar el acceso de alguien valida rol y gimnasios', async () => {
    const base = { chainId: CHAIN, userId: USER };
    expect(
      (await actions.setChainStaffAccessAction({}, form({ ...base, role: 'owner', access: 'some' }))).error,
    ).toMatch(/gimnasio/);
    expect(rpc).not.toHaveBeenCalled();
    await actions.setChainStaffAccessAction({}, form({ ...base, role: 'owner', access: 'some', gymIds: GYM }));
    expect(rpc).toHaveBeenLastCalledWith('set_chain_staff_access', {
      p_chain_id: CHAIN,
      p_user_id: USER,
      p_role: 'owner',
      p_all_gyms: false,
      p_gym_ids: [GYM],
    });
  });

  it('"ya existe" dice qué es lo que ya está, en cada formulario', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'ALREADY_EXISTS' } });
    expect((await actions.inviteGymAction({}, form({ chainId: CHAIN, slug: 'iron-norte' }))).error).toBe(
      'Ese gimnasio ya está en tu cadena.',
    );
    expect((await actions.addOwnGymAction({}, form({ chainId: CHAIN, gymId: GYM }))).error).toBe(
      'Ese gimnasio ya está en la cadena.',
    );
    const invite = { chainId: CHAIN, email: 'ana@x.com', role: 'supervisor', access: 'all' };
    expect((await actions.inviteChainStaffAction({}, form(invite))).error).toBe(
      'Esa persona ya es del equipo de la cadena.',
    );
  });

  it('anular una invitación valida el id y llama a la RPC que corresponde', async () => {
    expect(await actions.revokeChainStaffInviteAction({}, form({ inviteId: 'x' }))).toHaveProperty('error');
    expect(rpc).not.toHaveBeenCalled();
    await actions.revokeChainStaffInviteAction({}, form({ inviteId: GYM2 }));
    expect(rpc).toHaveBeenLastCalledWith('revoke_chain_staff_invite', { p_invite_id: GYM2 });
    await actions.cancelChainGymInviteAction({}, form({ inviteId: GYM2 }));
    expect(rpc).toHaveBeenLastCalledWith('cancel_chain_gym_invite', { p_invite_id: GYM2 });
  });
});
