import type * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { LANDING_DEFAULT } from '@gymbros/core';
import hero from '@/assets/landing/hero.jpg';

const { hero: slogan, strip } = LANDING_DEFAULT;

/** Marco de las pantallas de acceso: la foto y el eslogan de la portada de la landing, y el formulario al costado. */
export function AuthShell({
  title,
  lead,
  children,
}: {
  title: React.ReactNode;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-1 flex-col bg-background lg:grid lg:grid-cols-[1.1fr_1fr] lg:p-4">
      {/* En la compu, la foto flota como una tarjeta con margen y puntas redondeadas. */}
      <aside className="dark relative isolate flex min-h-31 flex-col sm:min-h-60 justify-between gap-6 overflow-hidden bg-[#0b0b0b] px-5 pb-14 pt-5 text-white sm:px-8 lg:sticky lg:top-4 lg:h-[calc(100svh-2rem)] lg:rounded-[2rem] lg:p-12">
        <Image
          src={hero}
          alt=""
          priority
          placeholder="blur"
          fill
          sizes="(min-width: 1024px) 55vw, 100vw"
          className="-z-10 object-cover object-[60%_center] opacity-60"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0b0b0b] via-[#0b0b0b]/50 to-[#0b0b0b]/20"
        />
        <Link
          // Con la portada en www, "/" de la app es el login: el logo tiene que ir a la portada.
          href={process.env.NEXT_PUBLIC_SITE_URL || '/'}
          className="inline-flex min-h-11 w-fit items-center rounded-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#c8f032]/50"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
          <img
            src="/brand/asset-2.svg"
            alt="GymBrOS, volver al inicio"
            width={140}
            height={27}
            className="h-7 w-auto"
          />
        </Link>
        <div className="hidden gap-6 sm:grid">
          <p className="max-w-md text-3xl font-black uppercase leading-[0.95] tracking-tight sm:text-4xl lg:text-6xl">
            {slogan.titleLead}{' '}
            <span className="block text-[#c8f032]">
              <span className="relative inline-block">
                {slogan.titleAccent}
                {/* Trazo a mano con el naranja de apoyo, como un subrayado de marcador. */}
                <svg
                  aria-hidden
                  viewBox="0 0 200 12"
                  preserveAspectRatio="none"
                  className="absolute -bottom-3 left-0 h-3 w-full text-highlight"
                >
                  <path
                    d="M3 9 C 60 2, 140 2, 197 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              </span>
            </span>
          </p>
          <ul className="hidden gap-2 text-sm font-bold uppercase tracking-wide text-white/80 lg:grid">
            {strip.map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#c8f032]" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* En el celular sube sobre la foto con las puntas redondeadas, como una hoja. */}
      <main className="relative -mt-8 flex flex-1 flex-col rounded-t-[2rem] bg-background px-5 py-6 sm:px-8 sm:py-10 lg:mt-0 lg:justify-center lg:rounded-none lg:py-16">
        {/* Campos y botones grandes como los de la landing, sin tocar cada formulario (solo los de @gymbros/ui). */}
        <div className="mx-auto grid w-full max-w-sm gap-5 sm:gap-8 [&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-full [&_[data-slot=button]]:font-bold [&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-xl [&_[data-slot=input]]:bg-card [&_[data-slot=input]]:pl-4">
          <div className="grid gap-2">
            <h1 className="text-3xl font-black uppercase leading-none tracking-tight sm:text-4xl">{title}</h1>
            {lead && <p className="text-sm leading-relaxed text-muted-foreground">{lead}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
