import { LANDING_DEFAULT } from '@gymbros/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const list = vi.fn();
const publishLanding = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ storage: { from: () => ({ list }) } }) }));
vi.mock('@/server/guard', () => ({ requirePlatformStaff: vi.fn() }));
// Sin alias @/ en vitest: imagesOf es el real, publishLanding se simula.
vi.mock('@/server/landing', async () => ({ ...(await import('../landing')), publishLanding }));

const { saveLandingAction } = await import('./landing');

const PHOTO = 'img/11111111-1111-4111-8111-111111111111.jpg';
const save = (image: string | null) => {
  const data = new FormData();
  data.set('content', JSON.stringify({ ...LANDING_DEFAULT, hero: { ...LANDING_DEFAULT.hero, image } }));
  return saveLandingAction({}, data);
};

describe('saveLandingAction: fotos que ya no están', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    publishLanding.mockResolvedValue({});
  });

  it('si la foto elegida ya se borró del bucket, no publica y pide subirla de nuevo', async () => {
    list.mockResolvedValue({ data: [{ name: 'otra.jpg' }] });
    expect((await save(PHOTO)).error).toMatch(/Volvé a subirla/);
    expect(publishLanding).not.toHaveBeenCalled();
  });

  it('con la foto en el bucket, publica', async () => {
    list.mockResolvedValue({ data: [{ name: PHOTO.slice(4) }] });
    expect((await save(PHOTO)).ok).toBeTruthy();
    expect(publishLanding).toHaveBeenCalledTimes(1);
  });

  it('las fotos de fábrica (null) no se buscan, y si no se puede listar no se frena la publicación', async () => {
    list.mockResolvedValue({ data: [] });
    expect((await save(null)).ok).toBeTruthy();
    list.mockResolvedValue({ data: null, error: { message: 'caído' } });
    expect((await save(PHOTO)).ok).toBeTruthy();
  });
});
