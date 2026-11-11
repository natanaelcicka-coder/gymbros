import type { Metadata, Viewport } from 'next';
import type * as React from 'react';
import { Geist } from 'next/font/google';
import { connection } from 'next/server';
import '@gymbros/ui/styles.css';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist-sans' });

export const metadata: Metadata = {
  title: { default: 'GymBrOS Admin', template: '%s · GymBrOS Admin' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#0b0f0c',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // El CSP lleva un nonce por request (proxy.ts): una página prerenderizada no lo tiene y el navegador le bloquea todos los scripts.
  await connection();
  return (
    <html lang="es-AR" className={`${geist.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
