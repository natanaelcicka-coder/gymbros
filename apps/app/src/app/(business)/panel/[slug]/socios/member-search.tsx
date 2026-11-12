'use client';

import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { Input } from '@gymbros/ui';
import { searchMembersAction } from '@/server/actions/member-search';
import type { MemberSearchResult } from '@/server/member-search';
import { MemberTable } from './member-table';

/**
 * Búsqueda con debounce de 300 ms por Server Action (T16): el texto no pasa por la URL.
 * Sin texto se ve la lista que armó el servidor (children), con sus filtros y páginas.
 */
export function MemberSearch({
  slug,
  archived,
  filter,
  filters,
  children,
}: {
  slug: string;
  archived: boolean;
  filter: 'deuda' | 'apto' | null;
  filters: ReactNode;
  children: ReactNode;
}) {
  const [value, setValue] = useState('');
  const [result, setResult] = useState<{ key: string; data: MemberSearchResult } | null>(null);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const query = value.trim();
  // El resultado vale para este texto con estos filtros: al cambiar uno, no se muestran filas viejas.
  const key = JSON.stringify([query, archived, filter]);

  // Escribir o cambiar de filtro vuelve a buscar con lo que esté puesto en los dos.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!query) return;
    timer.current = setTimeout(() => {
      startTransition(async () => {
        // Sin el catch, un corte de red tiraría toda la pantalla a error.tsx.
        const data = await searchMembersAction({ slug, query, archived, filter }).catch((): MemberSearchResult => ({
          rows: [],
          avatars: {},
          error: true,
        }));
        setResult({ key, data });
      });
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [slug, query, archived, filter, key]);

  const shown = query && result?.key === key ? result.data : null;
  // Solo esta línea se anuncia: leer la tabla entera con cada letra no sirve.
  const status = !query
    ? ''
    : !shown
      ? pending
        ? 'Buscando…'
        : ''
      : shown.error
        ? 'No pudimos buscar. Probá de nuevo.'
        : shown.rows.length === 0
          ? `No encontramos a nadie con “${query}”.`
          : shown.rows.length === 1
            ? '1 socio encontrado.'
            : `${shown.rows.length} socios encontrados.`;

  return (
    <>
      <div className="grid gap-1.5">
        <label htmlFor="member-search" className="text-sm font-medium">
          Buscar socio por nombre o teléfono
        </label>
        <Input
          id="member-search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Juan, #184 o 11 5555…"
          autoComplete="off"
          inputMode="search"
          type="search"
        />
      </div>

      {filters}

      {/* Siempre montado (vacío no ocupa lugar): una región viva que aparece de golpe no se anuncia. */}
      <p
        role="status"
        className={`text-sm empty:sr-only ${shown?.error ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {status}
      </p>

      {!query
        ? children
        : shown &&
          !shown.error &&
          shown.rows.length > 0 && (
            <MemberTable base={`/panel/${slug}/socios`} rows={shown.rows} avatars={shown.avatars} />
          )}
    </>
  );
}
