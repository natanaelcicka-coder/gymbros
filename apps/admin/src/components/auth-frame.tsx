import type * as React from 'react';
import { EnvBanner } from '@/components/env-banner';

/** Marco oscuro de las pantallas de acceso de la Admin (login y segundo factor). */
export function AuthFrame({ title, lead, children }: { title: string; lead: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="dark relative isolate flex min-h-svh flex-1 items-center justify-center overflow-hidden bg-[#0b0b0b] px-4 py-12 text-white">
      <EnvBanner className="absolute inset-x-0 top-0" />
      {/* Brillo lima de fondo, como acento de marca. */}
      <div
        aria-hidden
        className="absolute -top-40 left-1/2 -z-10 size-[36rem] -translate-x-1/2 rounded-full bg-brand/10 blur-3xl"
      />
      <div className="grid w-full max-w-sm gap-8">
        <div className="grid gap-5">
          <div className="flex items-center justify-between">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-2.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
            <span className="flex items-center gap-1.5 rounded-full border border-brand/40 px-3 py-1 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-brand">
              {/* Escudo dibujado acá: la Admin no tiene lucide-react entre sus dependencias. */}
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              Admin
            </span>
          </div>
          <div className="grid gap-2">
            <h1 className="text-3xl font-black uppercase leading-none tracking-tight">{title}</h1>
            <p className="text-sm leading-relaxed text-white/65">{lead}</p>
          </div>
        </div>
        {/* Campos y botones grandes, como en la app (solo los de @gymbros/ui). */}
        <div className="grid gap-4 rounded-3xl border border-white/10 bg-white/[0.04] p-6 [&_[data-slot=button]]:h-12 [&_[data-slot=button]]:rounded-full [&_[data-slot=button]]:font-bold [&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-xl [&_[data-slot=input]]:px-4">
          {children}
        </div>
        <p className="text-center text-xs text-white/60">Acceso solo para el equipo de GymBrOS.</p>
      </div>
    </main>
  );
}
