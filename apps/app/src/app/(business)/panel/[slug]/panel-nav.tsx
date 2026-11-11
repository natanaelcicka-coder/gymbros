'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Menú del panel: en el celular es una fila que se desliza; desde md, una columna. Marca la sección actual. */
export function PanelNav({ slug, items }: { slug: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const base = `/panel/${slug}`;

  return (
    <nav aria-label="Secciones" className="min-w-0 md:flex-1 md:overflow-y-auto">
      <ul className="flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:overflow-visible md:px-3 md:pb-6">
        {items.map((item) => {
          const href = base + item.href;
          const active = item.href === '' ? pathname === base : pathname.startsWith(href);
          return (
            <li key={item.label} className="shrink-0">
              <Link
                href={href}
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
    </nav>
  );
}
