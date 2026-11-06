'use client';

import { useEffect, useState } from 'react';

/** Contador regresivo del acceso de emergencia (T50): mm:ss hasta que vence. */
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

  return (
    <span className="font-mono">
      {minutes}:{String(seconds).padStart(2, '0')}
    </span>
  );
}
