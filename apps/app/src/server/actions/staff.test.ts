import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@/server/email', () => ({ sendTemplateEmail: vi.fn() }));
vi.mock('@gymbros/crypto', () => ({ normalizeEmail: vi.fn() }));

const { acceptInviteAction } = await import('./staff');

const form = (token: string) => {
  const data = new FormData();
  data.set('token', token);
  return data;
};

describe('aceptar la invitación al equipo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('solo manda a la base un token con la forma que arma invite_staff', async () => {
    for (const token of ['', 'abc', 'A'.repeat(64), 'a'.repeat(65), `${'a'.repeat(63)}/`]) {
      expect(await acceptInviteAction({}, form(token)), token).toEqual({ error: 'El link no es válido.' });
    }
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: { slug: 'norte' }, error: null });
    const token = 'a1'.repeat(32);
    await acceptInviteAction({}, form(token));
    expect(rpc).toHaveBeenCalledWith('accept_staff_invite', { p_token: token });
  });

  it('con el gimnasio suspendido o cerrado no promete que se pueden ver los datos', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'GYM_NOT_WRITABLE' } });
    expect(await acceptInviteAction({}, form('a1'.repeat(32)))).toEqual({
      error: 'Ese gimnasio no está tomando cambios en este momento. Consultá con quien te invitó.',
    });
  });
});
