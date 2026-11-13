import type { Metadata, Viewport } from 'next';
import type * as React from 'react';
import localFont from 'next/font/local';
import { connection } from 'next/server';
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

export const metadata: Metadata = {
  title: { default: 'GymBrOS Admin', template: '%s · GymBrOS Admin' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#0b0b0b',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // El CSP lleva un nonce por request (proxy.ts): una página prerenderizada no lo tiene y el navegador le bloquea todos los scripts.
  await connection();
  return (
    <html lang="es-AR" className={`${novaform.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
