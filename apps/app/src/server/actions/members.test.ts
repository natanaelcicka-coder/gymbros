import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@gymbros/crypto', () => ({
  decryptField: vi.fn(() => '1155556666'),
  encryptField: (text: string, purpose: string) => `cifrado:${purpose}:${text}`,
  encryptStaffText: (text: string) => (text.trim() ? `cifrado:${text.trim()}` : null),
}));

const { archiveMemberAction, revealPhoneAction, setMemberNumberAction, unlinkMemberAction } = await import('./members');

describe('ver el teléfono completo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('valida los ids con Zod antes de ir a la base', async () => {
    expect(await revealPhoneAction('x', 'y')).toEqual({ error: 'Revisá los datos.' });
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValue({ data: 'cifrado', error: null });
    const [gymId, memberId] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await revealPhoneAction(gymId, memberId)).toEqual({ phone: '1155556666' });
    expect(rpc).toHaveBeenCalledWith('reveal_member_contact', {
      p_gym_id: gymId,
      p_gym_member_id: memberId,
      p_kind: 'phone',
    });
  });
});

describe('archivar', () => {
  beforeEach(() => vi.clearAllMocks());

  it('el motivo opcional viaja cifrado; vacío va como null', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const [gymId, memberId] = [crypto.randomUUID(), crypto.randomUUID()];
    const archive = (reason: string) => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ gymId, slug: 'gym', memberId, reason })) data.set(key, value);
      return archiveMemberAction({}, data);
    };
    expect(await archive('Se mudó')).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('archive_gym_member', {
      p_gym_id: gymId,
      p_member_id: memberId,
      p_reason: 'cifrado:Se mudó',
    });
    await archive('   ');
    expect(rpc).toHaveBeenLastCalledWith('archive_gym_member', {
      p_gym_id: gymId,
      p_member_id: memberId,
      p_reason: null,
    });
  });
});

describe('desvincular y número de socio', () => {
  beforeEach(() => vi.clearAllMocks());
  const [gymId, memberId] = [crypto.randomUUID(), crypto.randomUUID()];
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ gymId, slug: 'gym', memberId, ...fields })) data.set(key, value);
    return data;
  };

  it('el motivo opcional de desvincular viaja cifrado; vacío va como null', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await unlinkMemberAction({}, form({ reason: 'No era su cuenta' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenLastCalledWith('unlink_gym_member', {
      p_gym_id: gymId,
      p_member_id: memberId,
      p_reason: 'cifrado:No era su cuenta',
    });
    await unlinkMemberAction({}, form({ reason: '' }));
    expect(rpc).toHaveBeenLastCalledWith('unlink_gym_member', {
      p_gym_id: gymId,
      p_member_id: memberId,
      p_reason: null,
    });
  });

  it('el motivo del número de socio viaja cifrado', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await setMemberNumberAction({}, form({ number: '#500', reason: ' El del papel ' }))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('set_member_number', {
      p_gym_id: gymId,
      p_member_id: memberId,
      p_number: 500,
      p_reason: 'cifrado:staff_text:El del papel',
    });
  });
});
