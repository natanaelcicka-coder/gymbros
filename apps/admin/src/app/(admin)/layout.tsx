import Link from 'next/link';
import { AdminNav } from '@/components/admin-nav';
import { requirePlatformStaff } from '@/server/guard';

const ROLE_LABEL: Record<string, string> = {
  superadmin: 'Superadmin',
  finance: 'Finanzas',
  support: 'Soporte',
  content_editor: 'Contenido',
  content_reviewer: 'Revisión',
  readonly: 'Solo lectura',
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { platformRole } = await requirePlatformStaff();

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      {/* Barra negra con la marca, la misma del panel de los gimnasios */}
      <aside className="bg-[#0b0b0b] text-white md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
        <div className="flex items-center gap-3 px-4 pb-3 pt-4 md:grid md:gap-4 md:px-6 md:pb-6 md:pt-7">
          <Link
            href="/"
            aria-label="GymBrOS Admin, inicio"
            className="w-fit rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img src="/brand/asset-2.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
          </Link>
          <div className="ml-auto flex items-center gap-2 md:ml-0 md:rounded-2xl md:bg-white/5 md:px-3.5 md:py-3 md:ring-1 md:ring-white/10">
            <span className="hidden text-sm font-bold md:inline">Admin</span>
            <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-brand-foreground">
              {ROLE_LABEL[platformRole] ?? platformRole}
            </span>
          </div>
          <form action="/auth/logout" method="post" className="md:hidden">
            <button
              type="submit"
              className="rounded-full px-3 py-1.5 text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Salir
            </button>
          </form>
        </div>
        <AdminNav />
        <form action="/auth/logout" method="post" className="hidden border-t border-white/10 px-3 py-4 md:block">
          <button
            type="submit"
            className="w-full rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Salir
          </button>
        </form>
      </aside>

      {/* min-w-0: sin esto, una tabla ancha estira toda la página en el celular en vez de deslizarse. */}
      <main id="contenido" className="mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 md:p-8">
        {children}
      </main>
    </div>
  );
}
