import type { Metadata, Viewport } from 'next';
import type * as React from 'react';
import localFont from 'next/font/local';
import { connection } from 'next/server';
import { themeColorFor } from '@gymbros/core';
import { envLabel } from '@/lib/env-label';
import { getTheme } from '@/server/theme';
import '@gymbros/ui/styles.css';
import './globals.css';

// La misma tipografía de la marca que la app (la usa --font-sans en @gymbros/ui/styles.css).
const novaform = localFont({
  src: [
    { path: '../fonts/novaform-regular.woff2', weight: '400' },
    { path: '../fonts/novaform-medium.woff2', weight: '500' },
    { path: '../fonts/novaform-bold.woff2', weight: '700' },
    { path: '../fonts/novaform-black.woff2', weight: '900' },
  ],
  variable: '--font-novaform',
  display: 'swap',
});

// Fuera de producción la pestaña también avisa el ambiente: "[STAGING] Planes SaaS · GymBrOS Admin".
const env = envLabel();
const prefix = env ? `[${env}] ` : '';

export const metadata: Metadata = {
  title: { default: `${prefix}GymBrOS Admin`, template: `${prefix}%s · GymBrOS Admin` },
  robots: { index: false, follow: false },
};

// La barra del sistema sigue al tema elegido (cookie gb-theme). Sin appleWebApp ni manifest: la Admin todavía
// no se instala (depende de probar Cloudflare Access en una PWA de iOS, 08 §2.3).
export async function generateViewport(): Promise<Viewport> {
  return {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: themeColorFor(await getTheme()),
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // El CSP lleva un nonce por request (proxy.ts): una página prerenderizada no lo tiene y el navegador le bloquea todos los scripts.
  await connection();
  const theme = await getTheme();
  return (
    // Claro u Oscuro forzados van como clase; "Automático" no pone nada y manda prefers-color-scheme.
    <html lang="es-AR" className={`${novaform.variable} h-full antialiased${theme === 'system' ? '' : ` ${theme}`}`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
