import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, Lock, Network } from 'lucide-react';
import { z } from 'zod';
import { mfaDaysLeft } from '@gymbros/core';
import { MfaBanner } from '@/app/(business)/panel/[slug]/mfa-banner';
import { NotificationBell } from '@/components/notification-bell';
import { CHAIN_ROLE_LABEL } from '@/lib/chain-labels';
import { ERROR_MESSAGES } from '@/lib/errors';
import { getMyChains } from '@/server/chains';
import { requireProfile } from '@/server/workspaces';
import { ChainTabs } from './chain-tabs';

const DAY_MONTH = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
});

// Fuera de (business): un supervisor de la cadena puede no ser del equipo de ningún gimnasio.
export default async function ChainLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const workspace = await requireProfile(`/cadena/${id}`);
  const chain = (await getMyChains()).find((c) => c.chain_id === id);
  if (!chain) notFound();
  // Misma regla que el panel del gimnasio: 14 días de gracia desde el alta en la cadena, después el segundo factor.
  if (!chain.mfa_ok) redirect(`/seguridad/mfa?next=/cadena/${id}`);
  const mfaDays = workspace.has_mfa ? null : mfaDaysLeft(chain.mfa_required_from);

  const base = `/cadena/${id}`;
  const tabs = [
    { href: '', label: 'Resumen' },
    { href: '/gimnasios', label: 'Gimnasios' },
    ...(chain.role === 'holder'
      ? [
          { href: '/equipo', label: 'Equipo' },
          { href: '/ajustes', label: 'Ajustes' },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>
      <header className="border-b bg-card px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:px-8">
        <div className="mx-auto grid w-full max-w-6xl gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/panel"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border bg-background hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft aria-hidden className="size-4" />
              <span className="sr-only">Volver a tus gimnasios</span>
            </Link>
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground"
            >
              <Network className="size-5" />
            </span>
            <div className="grid min-w-0 flex-1">
              <span className="line-clamp-2 break-words text-sm font-bold">{chain.name}</span>
              <span className="text-xs text-muted-foreground">
                Cadena · {CHAIN_ROLE_LABEL[chain.role] ?? chain.role}
              </span>
            </div>
            <NotificationBell />
          </div>
          <ChainTabs base={base} items={tabs} />
        </div>
      </header>

      {!chain.writable && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-destructive/40 bg-destructive/10 px-4 py-3 text-sm print:hidden md:px-8"
        >
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          <p className="min-w-0 break-words">{ERROR_MESSAGES.CHAIN_NOT_IN_PLAN}</p>
        </div>
      )}

      {mfaDays !== null && (
        <MfaBanner requiredFrom={DAY_MONTH.format(new Date(chain.mfa_required_from))} daysLeft={mfaDays} />
      )}

      <main id="contenido" className="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 md:p-8">
        {children}
      </main>
    </div>
  );
}
