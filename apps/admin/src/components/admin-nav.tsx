'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GROUPS } from './admin-nav-items';

/** Menú de la Admin en escritorio: columna con grupos desde md. En el celular manda la barra de abajo + "Más". */
export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Secciones" className="hidden min-w-0 md:block md:flex-1 md:overflow-y-auto">
      <div className="grid gap-4 px-3 pb-6">
        {GROUPS.map((group) => (
          <div key={group.title} className="grid gap-0.5">
            <h2 className="px-2.5 pb-1 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {group.title}
            </h2>
            <ul className="grid gap-0.5">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        active
                          ? 'bg-accent font-bold text-accent-foreground'
                          : 'font-medium text-foreground hover:bg-muted'
                      }`}
                    >
                      <Icon className={`size-[18px] ${active ? 'text-accent-foreground' : 'text-muted-foreground'}`} />
                      {label}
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
