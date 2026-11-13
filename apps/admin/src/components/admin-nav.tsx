'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GROUPS } from './admin-nav-items';

/** Menú de la Admin en escritorio: columna con grupos desde md. En el celular manda la barra de abajo + "Más". */
export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Secciones" className="hidden min-w-0 md:block md:flex-1 md:overflow-y-auto">
      <div className="grid gap-5 px-3 pb-6">
        {GROUPS.map((group) => (
          <div key={group.title} className="grid gap-1">
            <h2 className="px-3.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-white/60">
              {group.title}
            </h2>
            <ul className="grid gap-1">
              {group.items.map((item) => {
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`block whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        active ? 'bg-brand text-brand-foreground' : 'text-white/70 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
