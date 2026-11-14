import type * as React from 'react';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { safeNextPath } from '@gymbros/core';

const LINK = 'font-medium text-foreground underline underline-offset-4';

/** Confirmación visible de que mandamos un email: reemplaza al formulario para que no quede duda. */
export function EmailSentNotice({
  title,
  children,
  retryHref,
  accountNext,
}: {
  title: string;
  children: React.ReactNode;
  retryHref: string;
  /** Solo el alta: el `next` con el que llegó ('' si no traía). Suma la salida para quien ya tenía cuenta. */
  accountNext?: string;
}) {
  const next = safeNextPath(accountNext, '');
  const query = next ? `?next=${encodeURIComponent(next)}` : '';

  return (
    <div role="status" className="grid gap-4 rounded-2xl border bg-card p-5">
      <span className="flex size-11 items-center justify-center rounded-full bg-[#c8f032] text-[#0b0b0b]">
        <MailCheck aria-hidden className="size-5" />
      </span>
      <div className="grid gap-1.5">
        <p className="text-lg font-bold">{title}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Puede tardar un par de minutos. Si no lo ves, revisá la carpeta de spam o promociones.
        </p>
        {/* El alta no puede decir si el email ya estaba registrado: a esa persona no le llega nada. */}
        {accountNext !== undefined && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Si ya tenías cuenta, no te va a llegar el mail:{' '}
            <Link className={LINK} href={`/login${query}`}>
              entrá
            </Link>{' '}
            o{' '}
            <Link className={LINK} href={`/forgot-password${query}`}>
              recuperá tu contraseña
            </Link>
            .
          </p>
        )}
      </div>
      {/* Recarga completa: así el formulario vuelve vacío y se puede pedir otro. */}
      <a className="w-fit text-sm font-medium underline underline-offset-4" href={retryHref}>
        ¿No te llegó? Probá de nuevo
      </a>
    </div>
  );
}
