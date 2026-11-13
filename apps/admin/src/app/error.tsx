'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { Button } from '@gymbros/ui';
import { AuthFrame } from '@/components/auth-frame';

// El error no se muestra (puede traer el mensaje crudo de Postgres): va a Sentry, que limpia los datos personales.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <AuthFrame title="Algo salió mal" lead={<span role="alert">No pudimos cargar esta pantalla. Probá de nuevo.</span>}>
      <Button variant="brand" onClick={() => retry()}>
        Reintentar
      </Button>
      <Button asChild variant="ghost" className="text-white/70 hover:bg-white/10 hover:text-white">
        <Link href="/">Volver al inicio</Link>
      </Button>
    </AuthFrame>
  );
}
