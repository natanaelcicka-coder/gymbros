'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type * as React from 'react';
import { activeTab } from '@gymbros/core';
import { cn } from '@gymbros/ui';

export type TabItem = {
  href: string;
  label: string;
  /** Ya renderizado en el servidor: <Icon aria-hidden className="size-5" />. */
  icon: React.ReactNode;
  badge?: { count: number; srText: string };
  center?: boolean;
  rest?: boolean;
};

/** Reserva el alto de la barra fija para que no tape lo último del contenido. TabBar ya lo monta: no hace falta ponerlo aparte. */
export function TabBarSpacer() {
  return <div aria-hidden className="h-[var(--tab-bar-h)] shrink-0 md:hidden print:hidden" />;
}

/**
 * Las mismas pestañas como menú de arriba, solo desde md (en el celular está la barra de abajo).
 * Negro con la marca, como la barra del panel del gimnasio.
 */
export function TopNav({ items, home, hideOn = [] }: { items: TabItem[]; home: string; hideOn?: string[] }) {
  const pathname = usePathname();
  if (hideOn.some((prefix) => pathname.startsWith(prefix))) return null;
  const active = activeTab(pathname, items);

  return (
    // div y no header: la barra del gimnasio (GymBar) ya es el encabezado de la página; dos "banner" confunden al lector de pantalla.
    <div className="hidden bg-[#0b0b0b] text-white md:block print:hidden">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-6">
        <Link
          href={home}
          aria-label="GymBrOS, inicio"
          className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
          <img src="/brand/asset-2.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
        </Link>
        <nav aria-label="Principal" className="ml-auto">
          <ul className="flex items-center gap-1">
            {items.map((item, index) => {
              const current = index === active;
              const badge = item.badge && item.badge.count > 0 ? item.badge : null;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      // El anillo se separa de la pastilla: en la pestaña activa (lima) un anillo lima pegado no se vería.
                      'flex min-h-10 items-center gap-2 rounded-full px-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0b]',
                      current
                        ? 'bg-brand font-semibold text-brand-foreground'
                        : 'text-white/75 hover:bg-white/10 hover:text-white',
                    )}
                  >
                    {item.icon}
                    {item.label}
                    {badge && (
                      <span className="min-w-5 rounded-full bg-destructive px-1.5 text-center text-xs font-semibold leading-5 text-destructive-foreground">
                        {badge.count}
                        <span className="sr-only"> {badge.srText}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}

/**
 * Barra de pestañas de abajo, solo en el celular (desde md queda el menú de escritorio).
 * Los ítems llegan ya filtrados por rol desde el servidor; esto solo marca cuál está activo.
 * Monta su propio espaciador, así el layout solo pone <TabBar /> después del contenido.
 */
export function TabBar({ items, hideOn = [], label }: { items: TabItem[]; hideOn?: string[]; label?: string }) {
  const pathname = usePathname();
  // Pantallas a pantalla completa (resultado del check-in, kiosco): ni barra ni espaciador.
  if (hideOn.some((prefix) => pathname.startsWith(prefix))) return null;
  const active = activeTab(pathname, items);

  return (
    <>
      <TabBarSpacer />
      <nav
        aria-label={label ?? 'Principal'}
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card px-2 pt-2 pb-[var(--tab-bar-pad)] md:hidden print:hidden"
      >
        <ul className="mx-auto grid max-w-md auto-cols-fr grid-flow-col">
          {items.map((item, index) => {
            const current = index === active;
            const badge = item.badge && item.badge.count > 0 ? item.badge : null;
            return (
              <li key={item.href} className="flex">
                <Link
                  href={item.href}
                  aria-current={current ? 'page' : undefined}
                  // Sin aria-label: el nombre es el texto visible (WCAG 2.5.3); lo activo se nota por la pastilla y el peso, no solo por el color.
                  className={cn(
                    'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[0.7rem] leading-tight outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    current ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'relative grid place-items-center rounded-full',
                      item.center
                        ? '-mt-7 size-14 bg-brand text-brand-foreground shadow-md ring-4 ring-card'
                        : cn('h-7 w-12', current && 'bg-brand text-brand-foreground'),
                    )}
                  >
                    {item.icon}
                    {badge && (
                      <span className="absolute -right-1 -top-1.5 min-w-5 rounded-full bg-destructive px-1 text-center text-[0.65rem] font-semibold leading-5 text-destructive-foreground ring-2 ring-card">
                        {badge.count}
                        <span className="sr-only"> {badge.srText}</span>
                      </span>
                    )}
                  </span>
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
