import { LANDING_DEFAULT } from '@gymbros/core';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { publishLanding } = await import('./landing');

const USED = '11111111-1111-4111-8111-111111111111.jpg';
const OLD = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
const NEW = new Date().toISOString();

describe('publishLanding', () => {
  it('borra solo las fotos viejas que no usa nadie', async () => {
    const bucket = {
      upload: vi.fn().mockResolvedValue({ error: null }),
      list: vi.fn().mockResolvedValue({
        data: [
          { name: USED, created_at: OLD },
          { name: 'vieja-sin-usar.jpg', created_at: OLD },
          { name: 'nueva-sin-usar.jpg', created_at: NEW },
        ],
      }),
      remove: vi.fn().mockResolvedValue({ error: null }),
    };
    const supabase = {
      from: () => ({ select: () => ({ order: async () => ({ data: [], error: null }) }) }),
      storage: { from: () => bucket },
      rpc: vi.fn().mockResolvedValue({ error: null }),
    };
    const content = { ...LANDING_DEFAULT, hero: { ...LANDING_DEFAULT.hero, image: `img/${USED}` } };

    await publishLanding(supabase as never, content);

    expect(bucket.remove).toHaveBeenCalledTimes(1);
    expect(bucket.remove).toHaveBeenCalledWith(['img/vieja-sin-usar.jpg']);
  });
});
