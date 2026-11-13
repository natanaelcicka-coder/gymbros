'use client';

import type * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { activeTab } from '@gymbros/core';

type Tab = { href: string; label: string; icon: React.ReactNode; rest?: boolean };

/**
 * Barra de pestañas de la Admin en el celular (misma estructura que el TabBar de la App, sin ítem central).
 * Los ítems llegan ya filtrados por rol desde el servidor. Renderiza su propio espaciador para que el layout
 * solo monte <AdminTabBar />: así barra y espaciador se esconden juntos con hideOn.
 */
export function AdminTabBar({ items, hideOn = [], label }: { items: Tab[]; hideOn?: string[]; label?: string }) {
  const pathname = usePathname();
  if (hideOn.some((prefix) => pathname.startsWith(prefix))) return null;
  const current = activeTab(pathname, items);

  return (
    <>
      {/* Reserva el alto de la barra fija para que no tape el final del contenido. */}
      <div aria-hidden className="h-[var(--tab-bar-h)] md:hidden print:hidden" />
      <nav
        aria-label={label ?? 'Principal'}
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card px-2 pt-2 pb-[var(--tab-bar-pad)] md:hidden print:hidden"
      >
        <ul className="grid auto-cols-fr grid-flow-col">
          {items.map((item, i) => {
            const active = i === current;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[0.7rem] leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                    active ? 'font-semibold text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {/* La activa lleva la pastilla lima detrás del ícono y el texto en negrita: no depende solo del color. */}
                  <span
                    className={`grid h-7 w-12 place-items-center rounded-full ${
                      active ? 'bg-brand text-brand-foreground' : ''
                    }`}
                  >
                    {item.icon}
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
