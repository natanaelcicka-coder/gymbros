'use client';

import { useSyncExternalStore } from 'react';

const TIME = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const subscribe = (tick: () => void) => {
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
};
const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Hora del gimnasio con segundos. En el carnet le muestra a la recepción que no es una captura: una foto no avanza.
 * En el servidor no hay hora (0): se muestran guiones hasta que hidrata.
 */
export function LiveClock({ className }: { className?: string }) {
  const seconds = useSyncExternalStore(subscribe, nowSeconds, () => 0);
  return (
    <time className={`tabular-nums ${className ?? ''}`} aria-label="Hora actual">
      {seconds ? TIME.format(seconds * 1000) : '--:--:--'}
    </time>
  );
}
