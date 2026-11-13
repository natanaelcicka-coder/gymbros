'use client';

import { useEffect } from 'react';

/** Mientras se muestra el carnet, pide que la pantalla no se apague. Donde no existe, no hace nada. */
export function KeepScreenOn() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let left = false;
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen');
        if (left) await next.release();
        else lock = next;
      } catch {
        // Sin permiso o con batería baja el navegador lo niega: el carnet se sigue viendo igual.
      }
    };
    // El navegador suelta el bloqueo al cambiar de pestaña; al volver se pide de nuevo.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      left = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);
  return null;
}
