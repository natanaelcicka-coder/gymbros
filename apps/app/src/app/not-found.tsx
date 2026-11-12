import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto grid w-full max-w-sm flex-1 content-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">No encontramos esa página</h1>
      <p className="text-sm text-muted-foreground">Puede que el link esté mal escrito o que ya no exista.</p>
      <Link className="text-sm font-medium underline underline-offset-4" href="/inicio">
        Volver al inicio
      </Link>
    </main>
  );
}
