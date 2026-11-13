'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const GROUPS: { title: string; items: { href: string; label: string }[] }[] = [
  {
    title: 'Negocio',
    items: [
      { href: '/', label: 'Inicio' },
      { href: '/gimnasios', label: 'Gimnasios' },
      { href: '/facturacion', label: 'Facturación' },
      { href: '/planes', label: 'Planes' },
      { href: '/promociones', label: 'Promociones' },
      { href: '/altas', label: 'Altas' },
      { href: '/votos', label: 'Votos' },
      { href: '/landing', label: 'Landing' },
    ],
  },
  {
    title: 'Personas',
    items: [
      { href: '/usuarios', label: 'Usuarios' },
      { href: '/equipo', label: 'Equipo' },
      { href: '/auditoria', label: 'Auditoría' },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { href: '/estado', label: 'Estado' },
      { href: '/operacion', label: 'Operación' },
      { href: '/emergencia', label: 'Emergencia' },
    ],
  },
];

/** Menú de la Admin, igual al del panel del gimnasio: fila que se desliza en el celular, columna con grupos desde md. */
export function AdminNav() {
  const pathname = usePathname();
  const rowRef = useRef<HTMLDivElement>(null);

  // En el celular la fila se desliza: la sección actual queda a la vista aunque esté al final de la fila.
  useEffect(() => {
    const row = rowRef.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row && active && row.scrollWidth > row.clientWidth)
      row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
  }, [pathname]);

  return (
    <nav aria-label="Secciones" className="min-w-0 md:flex-1 md:overflow-y-auto">
      <div
        ref={rowRef}
        className="relative flex gap-1 overflow-x-auto px-3 pb-3 md:grid md:gap-5 md:overflow-visible md:pb-6"
      >
        {GROUPS.map((group) => (
          // En el celular el grupo "desaparece" (contents) y quedan todos los links en una sola fila.
          <div key={group.title} className="contents md:grid md:gap-1">
            <h2 className="hidden px-3.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-white/60 md:block">
              {group.title}
            </h2>
            <ul className="contents md:grid md:gap-1">
              {group.items.map((item) => {
                const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                return (
                  <li key={item.href} className="shrink-0">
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
