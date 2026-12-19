'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Secciones del panel de la cadena. La actual va marcada con peso y fondo. */
export function ChainTabs({ base, items }: { base: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Secciones de la cadena">
      <ul className="grid grid-cols-2 gap-1 min-[410px]:flex min-[410px]:flex-wrap">
        {items.map((item) => {
          const href = base + item.href;
          const active = item.href === '' ? pathname === base : pathname.startsWith(href);
          return (
            <li key={item.href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-11 w-full items-center justify-center rounded-full px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
