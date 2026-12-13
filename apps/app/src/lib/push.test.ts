import { afterEach, describe, expect, it, vi } from 'vitest';
import { unsubscribePush } from './push';

const withServiceWorker = (getRegistration: () => Promise<unknown>) =>
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });

describe('desuscribir el push al cerrar sesión', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('desuscribe el navegador y devuelve el endpoint', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    withServiceWorker(async () => ({
      pushManager: { getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/x', unsubscribe }) },
    }));
    expect(await unsubscribePush()).toBe('https://fcm.googleapis.com/x');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('sin service worker, sin push o sin suscripción devuelve null', async () => {
    vi.stubGlobal('navigator', {});
    expect(await unsubscribePush()).toBeNull();
    withServiceWorker(async () => undefined);
    expect(await unsubscribePush()).toBeNull();
    withServiceWorker(async () => ({}));
    expect(await unsubscribePush()).toBeNull();
    withServiceWorker(async () => ({ pushManager: { getSubscription: async () => null } }));
    expect(await unsubscribePush()).toBeNull();
  });

  it('si el navegador falla, no rompe el cierre de sesión', async () => {
    withServiceWorker(async () => {
      throw new Error('SecurityError');
    });
    expect(await unsubscribePush()).toBeNull();
    // Si la desuscripción falla, igual se borra la fila del servidor.
    withServiceWorker(async () => ({
      pushManager: {
        getSubscription: async () => ({
          endpoint: 'https://fcm.googleapis.com/y',
          unsubscribe: () => Promise.reject(new Error('x')),
        }),
      },
    }));
    expect(await unsubscribePush()).toBe('https://fcm.googleapis.com/y');
  });
});
