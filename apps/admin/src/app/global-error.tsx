'use client';

import './globals.css';
import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';
import { Button } from '@gymbros/ui';
import { AuthFrame } from '@/components/auth-frame';

// Reemplaza al layout raíz cuando falla: trae su propio <html>.
// El error no se muestra (puede traer el mensaje crudo de Postgres): va a Sentry, que limpia los datos personales.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es-AR" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <AuthFrame title="Algo salió mal" lead={<span role="alert">No pudimos cargar la Admin. Probá de nuevo.</span>}>
          <Button variant="brand" onClick={() => retry()}>
            Reintentar
          </Button>
        </AuthFrame>
      </body>
    </html>
  );
}
