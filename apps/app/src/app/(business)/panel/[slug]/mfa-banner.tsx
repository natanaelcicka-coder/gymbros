'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';

/**
 * Aviso de los 14 días de gracia sin segundo factor. Es cliente solo para volver a esta misma página
 * después de activarlo. Con 3 días o menos se vuelve más visible. Nunca se esconde: en el celular solo se achica.
 */
export function MfaBanner({ requiredFrom, daysLeft }: { requiredFrom: string; daysLeft: number }) {
  const pathname = usePathname();
  const urgent = daysLeft <= 3;
  const href = `/seguridad/mfa?next=${encodeURIComponent(pathname)}`;
  const why = `Nos tomamos muy en serio la seguridad y la protección de tus datos. Por eso, protegé tu cuenta: activá el segundo factor. Es obligatorio desde el ${requiredFrom}.`;

  return (
    <div
      className={`flex items-start gap-2 border-b px-4 py-3 text-sm print:hidden md:px-8 ${
        urgent ? 'border-warning bg-warning/20 font-semibold' : 'border-warning/40 bg-warning/10'
      }`}
      role="status"
    >
      <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      {/* Urgente: completo también en el celular. Si no, desde md. */}
      <p className={`min-w-0 break-words ${urgent ? '' : 'hidden md:block'}`}>
        {why}
        {urgent && (daysLeft === 1 ? ' Falta 1 día.' : ` Faltan ${daysLeft} días.`)}{' '}
        <Link className="font-semibold underline underline-offset-4" href={href}>
          Activar ahora
        </Link>
      </p>
      {!urgent && (
        // En el celular, un renglón: el porqué queda plegado en el mismo texto y el link a mano.
        <div className="-my-3 flex min-w-0 flex-1 items-start gap-2 md:hidden">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer rounded-sm py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Activá el segundo factor.<span className="sr-only"> Por qué te lo pedimos.</span>
            </summary>
            <p className="break-words pb-3 text-xs">{why}</p>
          </details>
          <Link
            className="inline-flex min-h-11 shrink-0 items-center rounded-md px-1 font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            href={href}
          >
            Activalo
          </Link>
        </div>
      )}
    </div>
  );
}
