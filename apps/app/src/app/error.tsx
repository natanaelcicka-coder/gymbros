'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { Button } from '@gymbros/ui';

// El error no se muestra (puede traer el mensaje crudo de Postgres): va a Sentry, que limpia los datos personales.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <main className="mx-auto grid w-full max-w-sm flex-1 content-center justify-items-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Algo salió mal</h1>
      <p role="alert" className="text-sm text-muted-foreground">
        No pudimos cargar esta pantalla. Probá de nuevo.
      </p>
      <Button onClick={() => retry()}>Reintentar</Button>
      <Link className="text-sm font-medium underline underline-offset-4" href="/inicio">
        Volver al inicio
      </Link>
    </main>
  );
}
