'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button } from '@gymbros/ui';
import { revealPhoneAction } from '@/server/actions/members';

/** El teléfono completo se muestra 30 segundos y se vuelve a ocultar (T16). */
export function RevealPhone({ gymId, memberId }: { gymId: string; memberId: string }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!phone) return;
    const timer = setTimeout(() => setPhone(null), 30_000);
    return () => clearTimeout(timer);
  }, [phone]);

  function reveal() {
    setError(null);
    startTransition(async () => {
      const result = await revealPhoneAction(gymId, memberId);
      if (result.error) setError(result.error);
      else setPhone(result.phone ?? null);
    });
  }

  if (phone) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="font-mono">{phone}</span>
        <a className="underline" href={`tel:${phone}`}>
          Llamar
        </a>
        <Button type="button" size="sm" variant="ghost" onClick={() => setPhone(null)}>
          Ocultar
        </Button>
        <span className="text-xs text-muted-foreground">Se oculta solo en 30 s</span>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={reveal} disabled={pending}>
        {pending ? 'Buscando…' : 'Ver teléfono completo'}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
