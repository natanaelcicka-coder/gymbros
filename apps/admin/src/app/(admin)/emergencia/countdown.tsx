'use client';

import { useEffect, useState } from 'react';
import { cn } from '@gymbros/ui';
import { ClockIcon } from '@/components/status-icons';

const SOON = 5 * 60_000;

/** Contador regresivo del acceso de emergencia (T50): píldora con mm:ss hasta que vence; en naranja los últimos 5 minutos. */
export function Countdown({ expiresAt }: { expiresAt: string }) {
  const [left, setLeft] = useState(() => Math.max(0, new Date(expiresAt).getTime() - new Date().getTime()));

  useEffect(() => {
    const timer = setInterval(() => {
      setLeft(Math.max(0, new Date(expiresAt).getTime() - new Date().getTime()));
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const minutes = Math.floor(left / 60000);
  const seconds = Math.floor((left % 60000) / 1000);
  const soon = left < SOON;

  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold text-foreground',
        soon ? 'border-warning/60 bg-warning/10' : 'bg-muted',
      )}
    >
      <ClockIcon className={cn('size-3.5', soon ? 'text-warning' : 'text-muted-foreground')} />
      {left === 0 ? (
        'Venció'
      ) : (
        <>
          Vence en{' '}
          {/* El servidor y el navegador pueden diferir en un segundo. */}
          <span suppressHydrationWarning className="font-mono tabular-nums">
            {minutes}:{String(seconds).padStart(2, '0')}
          </span>
        </>
      )}
    </span>
  );
}
