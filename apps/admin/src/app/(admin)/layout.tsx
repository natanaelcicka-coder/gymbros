import Link from 'next/link';
import { requirePlatformStaff } from '@/server/guard';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { platformRole } = await requirePlatformStaff();

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>
      <header className="flex flex-wrap items-center gap-4 border-b px-4 py-3">
        <span className="font-semibold">GymBrOS Admin</span>
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{platformRole}</span>
        <nav aria-label="Secciones" className="flex flex-wrap gap-3 text-sm">
          <Link className="underline" href="/">
            Inicio
          </Link>
          <Link className="underline" href="/gimnasios">
            Gimnasios
          </Link>
          <Link className="underline" href="/facturacion">
            Facturación
          </Link>
          <Link className="underline" href="/planes">
            Planes
          </Link>
          <Link className="underline" href="/landing">
            Landing
          </Link>
          <Link className="underline" href="/usuarios">
            Usuarios
          </Link>
          <Link className="underline" href="/auditoria">
            Auditoría
          </Link>
          <Link className="underline" href="/equipo">
            Equipo
          </Link>
          <Link className="underline" href="/estado">
            Estado
          </Link>
          <Link className="underline" href="/operacion">
            Operación
          </Link>
          <Link className="underline" href="/emergencia">
            Emergencia
          </Link>
        </nav>
        <form action="/auth/logout" method="post" className="ml-auto">
          <button type="submit" className="text-sm underline">
            Salir
          </button>
        </form>
      </header>
      <main id="contenido" className="flex-1 p-4">{children}</main>
    </div>
  );
}

