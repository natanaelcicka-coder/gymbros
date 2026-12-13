'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { appHref } from '@/lib/app-href';
import { ArrowRight } from 'lucide-react';

type Item = { href: `#${string}`; label: string };

const FOCUS = 'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#c8f032]/50';

/**
 * Menú de la landing: al bajar se vuelve una cápsula flotante, un indicador lima sigue al mouse
 * (o marca la sección visible), una barra muestra cuánto se leyó y en el celular se abre un panel.
 */
export function LandingNav({ items, cta }: { items: Item[]; cta: string }) {
  const [scrolled, setScrolled] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const progress = useRef<HTMLDivElement>(null);

  // Scroll: estado de la cápsula y barra de progreso (por ref, sin re-render en cada píxel).
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setScrolled(y > 24);
        setPastHero(y > window.innerHeight * 0.7);
        if (progress.current) progress.current.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Sección visible: la que cruza la franja del medio de la pantalla.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(`#${entry.target.id}`);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    for (const { href } of items) {
      const section = document.getElementById(href.slice(1));
      if (section) observer.observe(section);
    }
    const onTop = () => window.scrollY < window.innerHeight * 0.5 && setActive(null);
    window.addEventListener('scroll', onTop, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onTop);
    };
  }, [items]);

  // El indicador se mueve al link con mouse; si no hay, al de la sección visible.
  const target = hovered ?? active;

  // Panel del celular: Escape cierra y el foco vuelve al botón.
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const floating = scrolled || open;

  return (
    // Barra negra sólida siempre: transparente no se leía sobre las secciones claras.
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-[#0b0b0b] shadow-[0_8px_40px_-16px_rgba(0,0,0,0.9)]">
      <div
        className={`mx-auto flex max-w-[75rem] items-center justify-between gap-4 px-4 transition-[padding] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none sm:px-6 ${
          floating ? 'py-2.5' : 'py-5'
        }`}
      >
        <Link href="/" aria-label="GymBrOS, inicio" className={`shrink-0 rounded-md ${FOCUS}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
          <img
            src="/brand/asset-2.svg"
            alt="GymBrOS"
            width={160}
            height={31}
            className={`w-auto transition-all duration-500 motion-reduce:transition-none ${floating ? 'h-6 sm:h-7' : 'h-7 sm:h-8'}`}
          />
        </Link>

        {/* El fondo y el texto cambian juntos para conservar el contraste al pasar de sección. */}
        <nav
          aria-label="Secciones"
          className="relative hidden rounded-full border border-white/10 bg-white/[0.04] p-1 md:block"
          onMouseLeave={() => setHovered(null)}
        >
          <ul className="flex items-center">
            {items.map((item) => {
              const lit = target === item.href;
              return (
                <li key={item.href}>
                  <a
                    href={item.href}
                    aria-current={active === item.href ? 'location' : undefined}
                    onMouseEnter={() => setHovered(item.href)}
                    onFocus={() => setHovered(item.href)}
                    onBlur={() => setHovered(null)}
                    className={`relative block rounded-full px-4 py-2 text-sm font-semibold transition-shadow motion-reduce:transition-none ${FOCUS} ${
                      lit
                        ? 'bg-[#c8f032] text-[#0b0b0b] shadow-[0_0_14px_-6px_#c8f032]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href={appHref('/empezar')}
            tabIndex={pastHero ? undefined : -1}
            aria-hidden={pastHero ? undefined : true}
            className={`group hidden h-11 items-center gap-1.5 rounded-full bg-[#c8f032] px-4 text-sm font-bold text-[#0b0b0b] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#d6f55c] motion-reduce:transition-none lg:inline-flex ${FOCUS} ${
              pastHero ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-3 opacity-0'
            }`}
          >
            {cta}
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link
            href={appHref('/login')}
            className={`inline-flex h-11 items-center rounded-full border border-white/25 px-5 text-sm font-bold text-white transition-colors hover:border-white/50 hover:bg-white/10 ${FOCUS}`}
          >
            Ingresar
          </Link>
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls="menu-celular"
            aria-label={open ? 'Cerrar el menú' : 'Abrir el menú'}
            onClick={() => setOpen((v) => !v)}
            className={`relative grid size-11 place-items-center rounded-full border border-white/25 text-white md:hidden ${FOCUS}`}
          >
            {[0, 1].map((line) => (
              <span
                key={line}
                aria-hidden
                className={`absolute h-0.5 w-4 rounded-full bg-current transition-transform duration-300 motion-reduce:transition-none ${
                  open ? (line ? '-rotate-45' : 'rotate-45') : line ? 'translate-y-[3px]' : '-translate-y-[3px]'
                }`}
              />
            ))}
          </button>
        </div>
      </div>

      {/* Barra de lectura, sobre la línea de abajo de la barra */}
      <div
        ref={progress}
        aria-hidden
        className={`absolute inset-x-0 -bottom-px h-0.5 origin-left bg-[#c8f032] transition-opacity duration-500 ${scrolled && !open ? 'opacity-100' : 'opacity-0'}`}
        style={{ transform: 'scaleX(0)' }}
      />

      {/* Celular: panel con links escalonados, continúa la barra */}
      <div id="menu-celular" hidden={!open} className="mx-auto max-w-6xl px-2 pb-3 md:hidden">
        <nav aria-label="Secciones">
          <ul className="grid">
            {items.map((item, index) => (
              <li
                key={item.href}
                className="animate-[menu-in_400ms_cubic-bezier(0.22,1,0.36,1)_both] motion-reduce:animate-none"
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <a
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={active === item.href ? 'location' : undefined}
                  className={`flex items-center justify-between border-b border-white/10 px-4 py-4 text-lg font-bold text-white transition-colors hover:bg-white/5 hover:text-[#c8f032] ${FOCUS}`}
                >
                  {item.label}
                  <span
                    aria-hidden
                    className={`size-2 rounded-full transition-colors ${active === item.href ? 'bg-[#c8f032]' : 'bg-white/20'}`}
                  />
                </a>
              </li>
            ))}
            <li
              className="animate-[menu-in_400ms_cubic-bezier(0.22,1,0.36,1)_both] p-2 motion-reduce:animate-none"
              style={{ animationDelay: `${items.length * 60}ms` }}
            >
              <Link
                href={appHref('/empezar')}
                className={`flex h-12 items-center justify-center gap-2 rounded-full bg-[#c8f032] text-sm font-bold text-[#0b0b0b] ${FOCUS}`}
              >
                {cta} <ArrowRight aria-hidden className="size-4" />
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
