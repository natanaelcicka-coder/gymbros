'use client';

import './globals.css';
import { Button } from '@gymbros/ui';

// Reemplaza al layout raíz cuando falla: trae su propio <html>. Nunca se muestra ni se loguea el error.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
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
