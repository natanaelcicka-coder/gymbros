import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/errors', () => import('../../lib/errors'));
vi.mock('@/lib/form', () => import('../../lib/form'));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));
vi.mock('@gymbros/crypto', () => ({ decryptField: vi.fn(() => '1155556666') }));

const { revealPhoneAction } = await import('./members');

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
