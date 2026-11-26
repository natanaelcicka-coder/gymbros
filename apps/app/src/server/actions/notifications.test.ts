import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }));

const { markAllRead } = await import('./notifications');

describe('markAllRead', () => {
  beforeEach(() => vi.clearAllMocks());

  it('marca todo y refresca la bandeja', async () => {
    rpc.mockResolvedValue({ error: null });
    await markAllRead();
    expect(rpc).toHaveBeenCalledWith('mark_notifications_read', { p_ids: null });
    expect(revalidatePath).toHaveBeenCalledWith('/avisos');
  });

  it('si la RPC falla hace throw con el código: no se ve como "listo"', async () => {
    rpc.mockResolvedValue({ error: { code: '57014', message: 'canceling statement' } });
    await expect(markAllRead()).rejects.toThrow('mark_notifications_read failed: 57014');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
