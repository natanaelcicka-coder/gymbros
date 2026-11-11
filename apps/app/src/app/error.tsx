'use client';

import Link from 'next/link';
import { Button } from '@gymbros/ui';

// Nunca se muestra ni se loguea el error: puede traer el mensaje crudo de Postgres o datos personales.
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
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
