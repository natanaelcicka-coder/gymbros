'use client';

import './globals.css';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { Button } from '@gymbros/ui';

// Reemplaza al layout raíz cuando falla: trae su propio <html>.
// El error no se muestra (puede traer el mensaje crudo de Postgres): va a Sentry, que limpia los datos personales.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es-AR" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <main className="mx-auto grid w-full max-w-sm flex-1 content-center justify-items-center gap-4 p-6 text-center">
          <h1 className="text-2xl font-semibold">Algo salió mal</h1>
          <p role="alert" className="text-sm text-muted-foreground">
            No pudimos cargar la Admin. Probá de nuevo.
          </p>
          <Button onClick={() => retry()}>Reintentar</Button>
        </main>
      </body>
    </html>
  );
}
