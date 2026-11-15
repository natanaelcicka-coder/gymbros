'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Secciones del panel de la cadena. En el celular se deslizan de costado; la actual va marcada con peso y fondo. */
export function ChainTabs({ base, items }: { base: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Secciones de la cadena"
      className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0"
    >
      <ul className="flex w-max gap-1">
        {items.map((item) => {
          const href = base + item.href;
          const active = item.href === '' ? pathname === base : pathname.startsWith(href);
          return (
            <li key={item.href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active ? 'bg-foreground font-bold text-background' : 'text-muted-foreground hover:bg-muted'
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
