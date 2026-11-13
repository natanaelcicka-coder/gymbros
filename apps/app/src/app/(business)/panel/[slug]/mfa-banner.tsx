'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';

/**
 * Aviso de los 14 días de gracia sin segundo factor. Es cliente solo para volver a esta misma página
 * después de activarlo. Con 3 días o menos se vuelve más visible.
 */
export function MfaBanner({ requiredFrom, daysLeft }: { requiredFrom: string; daysLeft: number }) {
  const pathname = usePathname();
  const urgent = daysLeft <= 3;

  return (
    <div
      className={`flex items-start gap-2 border-b px-4 py-3 text-sm print:hidden md:px-8 ${
        urgent ? 'border-warning bg-warning/20 font-semibold' : 'border-warning/40 bg-warning/10'
      }`}
      role="status"
    >
      <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <p className="min-w-0 break-words">
        Nos tomamos muy en serio la seguridad y la protección de tus datos. Por eso, protegé tu cuenta: activá el
        segundo factor. Es obligatorio desde el {requiredFrom}.
        {urgent && (daysLeft === 1 ? ' Falta 1 día.' : ` Faltan ${daysLeft} días.`)}{' '}
        <Link
          className="font-semibold underline underline-offset-4"
          href={`/seguridad/mfa?next=${encodeURIComponent(pathname)}`}
        >
          Activar ahora
        </Link>
      </p>
    </div>
  );
}
