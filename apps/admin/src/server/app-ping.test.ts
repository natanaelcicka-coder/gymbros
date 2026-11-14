import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { pingApp } = await import('./app-ping');

const reply = (status: number) => ({ status }) as Response;
/** Hace que cada pedido "tarde" lo que diga la lista, sin esperar de verdad. */
function clock(durations: number[]) {
  let now = 0;
  const marks = durations.flatMap((ms) => [now, (now += ms)]);
  vi.spyOn(performance, 'now').mockImplementation(() => marks.shift() ?? now);
}

describe('pingApp', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('sin URL configurada devuelve null y no pide nada', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    expect(await pingApp()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('si responde rápido alcanza con un pedido', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200));
    clock([250]);
    expect(await pingApp()).toEqual({ status: 200, ms: 250 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('un arranque en frío no cuenta: mide de nuevo y vale la segunda', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200));
    clock([3435, 240]);
    expect(await pingApp()).toEqual({ status: 200, ms: 240 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('si la segunda también es lenta, lo dice', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200));
    clock([3435, 3600]);
    expect(await pingApp()).toEqual({ status: 200, ms: 3600 });
  });

  it('si no contesta se reintenta una vez y, si sigue sin contestar, queda sin estado', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('timeout'));
    clock([5000, 5000]);
    expect(await pingApp()).toEqual({ status: null, ms: 5000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
