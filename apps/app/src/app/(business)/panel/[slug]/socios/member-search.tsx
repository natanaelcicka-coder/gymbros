'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@gymbros/ui';

/** Búsqueda con debounce de 300 ms sobre ?q= (T16). */
export function MemberSearch({ slug, initial }: { slug: string; initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const params = new URLSearchParams();
      if (next.trim()) params.set('q', next.trim());
      router.replace(`/panel/${slug}/socios${params.size ? `?${params.toString()}` : ''}`);
    }, 300);
  }

  return (
    <div className="grid gap-1.5">
      <label htmlFor="member-search" className="text-sm font-medium">
        Buscar socio por nombre o teléfono
      </label>
      <Input
        id="member-search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Juan, #184 o 11 5555…"
        autoComplete="off"
        inputMode="search"
        type="search"
      />
    </div>
  );
}
