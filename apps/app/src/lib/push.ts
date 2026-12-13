/**
 * Desuscribe este navegador del push y devuelve el endpoint, para que el servidor borre su fila al cerrar la
 * sesión. Nunca falla: sin service worker, sin push o sin suscripción devuelve null y el cierre sigue.
 */
export async function unsubscribePush(): Promise<string | null> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    // getRegistration y no .ready: si nunca se registró el service worker, .ready no resuelve nunca.
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return null;
    await subscription.unsubscribe().catch(() => false);
    return subscription.endpoint;
  } catch {
    return null;
  }
}
