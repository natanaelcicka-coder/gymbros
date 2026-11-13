'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Menú del panel en la barra lateral (desde md; en el celular manda la barra de abajo). Marca la sección actual. */
export function PanelNav({ slug, items }: { slug: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  const base = `/panel/${slug}`;

  return (
    <nav aria-label="Secciones" className="min-w-0 flex-1 overflow-y-auto">
      <ul className="grid gap-1 px-3 pb-6">
        {items.map((item) => {
          const href = base + item.href;
          const active = item.href === '' ? pathname === base : pathname.startsWith(href);
          return (
            <li key={item.label}>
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
