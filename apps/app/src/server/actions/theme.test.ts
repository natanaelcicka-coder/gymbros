import { beforeEach, describe, expect, it, vi } from 'vitest';

const set = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));

const { setThemeAction } = await import('./theme');

const form = (theme: string) => {
  const data = new FormData();
  data.set('theme', theme);
  return data;
};

describe('setThemeAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['system', 'light', 'dark'])('guarda %s en la cookie del dispositivo', async (theme) => {
    await setThemeAction(form(theme));
    expect(set).toHaveBeenCalledWith('gb-theme', theme, expect.objectContaining({ path: '/', httpOnly: true, sameSite: 'lax' }));
  });

  it.each(['', 'Dark', 'blue', 'dark; path=/x'])('rechaza %j sin tocar la cookie', async (theme) => {
    await setThemeAction(form(theme));
    expect(set).not.toHaveBeenCalled();
  });

  it('sin el campo no hace nada', async () => {
    await setThemeAction(new FormData());
    expect(set).not.toHaveBeenCalled();
  });
});
