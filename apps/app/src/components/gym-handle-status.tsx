'use client';

import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { HANDLE_RE, normalizeHandle, type HandleCheck } from '@/lib/gym-handle';
import { checkGymHandleAction } from '@/server/actions/gym-handle';

export type HandleState = 'empty' | 'format' | 'checking' | 'available' | 'taken' | 'unknown';

/** Revisa en vivo si el @ está libre: espera a que la persona deje de escribir y descarta respuestas viejas. */
export function useHandleCheck(slug: string, city = '') {
  const handle = normalizeHandle(slug);
  const valid = HANDLE_RE.test(handle);
  const [result, setResult] = useState<{ handle: string; check: HandleCheck | null } | null>(null);

  useEffect(() => {
    if (!valid) return;
    let live = true;
    const timer = setTimeout(() => {
      checkGymHandleAction({ slug: handle, city: city.trim() || undefined })
        .catch(() => null)
        .then((check) => {
          if (live) setResult({ handle, check });
        });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [handle, valid, city]);

  const check = result?.handle === handle ? result.check : null;
  const state: HandleState = !handle
    ? 'empty'
    : !valid
      ? 'format'
      : result?.handle !== handle
        ? 'checking'
        : !check
          ? 'unknown'
          : check.available
            ? 'available'
            : 'taken';
  return { handle, state, check };
}

/** El aviso debajo del campo: libre, ocupado (con sugerencias libres para tocar) o formato inválido. */
export function HandleStatus({
  id,
  handle,
  state,
  check,
  onPick,
}: {
  id: string;
  handle: string;
  state: HandleState;
  check: HandleCheck | null;
  onPick: (slug: string) => void;
}) {
  const suggestions = state === 'taken' ? (check?.suggestions ?? []) : [];
  return (
    <div className="grid gap-2">
      {/* Región viva siempre montada: así el lector de pantalla anuncia cada cambio. */}
      <p id={id} role="status" aria-live="polite" className="min-h-4 text-xs">
        {state === 'format' && (
          <span className="text-destructive">Usá entre 3 y 40 letras minúsculas, números o guiones.</span>
        )}
        {state === 'checking' && <span className="text-muted-foreground">Fijándonos si @{handle} está libre…</span>}
        {state === 'available' && (
          <span className="inline-flex items-center gap-1 font-semibold text-success">
            <Check aria-hidden className="size-3.5" /> @{handle} está disponible
          </span>
        )}
        {state === 'taken' && (
          <span className="inline-flex items-center gap-1 font-semibold text-destructive">
            <X aria-hidden className="size-3.5" />
            {check?.reason === 'RESERVED' ? `@${handle} está reservado` : `@${handle} ya está en uso`}
          </span>
        )}
      </p>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Libres:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onPick(s)}
              className="rounded-full border px-3 py-1.5 font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              @{s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
