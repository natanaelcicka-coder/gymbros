'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SIDE_ITEM } from './nav';

export type PanelNavItem = { href: string; label: string; group?: string; icon: ReactNode; count?: number };

/** Menú del panel en la barra lateral (desde md; en el celular manda la barra de abajo). Agrupado y con la sección actual marcada. */
export function PanelNav({ slug, items }: { slug: string; items: PanelNavItem[] }) {
  const pathname = usePathname();
  const base = `/panel/${slug}`;
  // Los grupos salen en el orden de NAV; un ítem de función de plan sin grupo va al final.
  const groups = new Map<string, PanelNavItem[]>();
  for (const item of items) {
    const group = item.group ?? 'Más herramientas';
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }

  return (
    <nav aria-label="Secciones" className="min-w-0 flex-1 overflow-y-auto px-3 pb-4">
      {[...groups].map(([group, list], index) => (
        <div key={group}>
          {/* Párrafo y no h2: la barra va antes del h1 de la página en el DOM. */}
          <p
            id={`grupo-${index}`}
            className="px-2.5 pb-1.5 pt-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground"
          >
            {group}
          </p>
          <ul aria-labelledby={`grupo-${index}`} className="grid gap-0.5">
            {list.map((item) => {
              const href = base + item.href;
              const active = item.href === '' ? pathname === base : pathname.startsWith(href);
              return (
                <li key={item.href}>
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`${SIDE_ITEM} ${active ? 'bg-accent font-bold text-accent-foreground hover:bg-accent' : ''}`}
                  >
                    <span className={active ? '' : 'text-muted-foreground'}>{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {!!item.count && (
                      <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-brand-foreground">
                        {item.count}
                        <span className="sr-only"> {item.count === 1 ? 'pendiente' : 'pendientes'}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
