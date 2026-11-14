import { LANDING_DEFAULT } from '@gymbros/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { getLanding } = await import('./landing');

const respond = (status: number, body: unknown = {}) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));
const errors = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('getLanding', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lee lo publicado sin la caché de datos de Next', async () => {
    const published = { ...LANDING_DEFAULT, footer: { tagline: 'Publicado desde la Admin.' } };
    const fetchMock = respond(200, published);

    expect((await getLanding()).footer.tagline).toBe('Publicado desde la Admin.');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/storage\/v1\/object\/public\/landing\/content\.json$/);
    expect(init).toMatchObject({ cache: 'no-store' });
    expect(init).not.toHaveProperty('next');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('sin publicar (400 o 404) sale el de fábrica, sin ruido en los logs', async () => {
    const log = errors();
    for (const status of [400, 404]) {
      respond(status);
      expect(await getLanding()).toBe(LANDING_DEFAULT);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it('si Storage falla sale el de fábrica y queda solo el status en el log', async () => {
    const log = errors();
    respond(503, { message: 'detalle que no va al log' });
    expect(await getLanding()).toBe(LANDING_DEFAULT);
    expect(log).toHaveBeenCalledWith('landing: Storage respondió', 503);
  });

  it('si el pedido se cae o lo publicado no valida, sale el de fábrica y queda rastro', async () => {
    const log = errors();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('timeout'));
    expect(await getLanding()).toBe(LANDING_DEFAULT);
    respond(200, { hero: 'roto' });
    expect(await getLanding()).toBe(LANDING_DEFAULT);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
