import Link from 'next/link';
import { AdminNav } from '@/components/admin-nav';
import { ALL, GROUPS, isTab } from '@/components/admin-nav-items';
import { AdminTabBar } from '@/components/admin-tab-bar';
import { EnvBanner } from '@/components/env-banner';
import { LogOutIcon, MenuIcon } from '@/components/status-icons';
import { envLabel } from '@/lib/env-label';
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

  // Pestañas del celular, filtradas por rol en el servidor; el resto del menú vive en "Más".
  const tabs = [
    ...GROUPS.flatMap((group) => group.items)
      .filter((item) => isTab(item, platformRole))
      // La pestaña propia del rol (Estado o Facturación) va última, antes de "Más" (08 §5.2).
      .sort((a, b) => Number(a.tab !== ALL) - Number(b.tab !== ALL))
      .map(({ href, label, icon: Icon }) => ({ href, label, icon: <Icon className="size-5" /> })),
    { href: '/mas', label: 'Más', icon: <MenuIcon className="size-5" />, rest: true },
  ];

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Saltar al contenido
      </a>

      {/* En el celular es la app bar (con tokens, sigue el tema); desde md, la barra lateral (también con tokens). */}
      <aside className="sticky top-0 z-30 border-b bg-card pt-[env(safe-area-inset-top)] text-foreground md:flex md:h-dvh md:w-64 md:shrink-0 md:flex-col md:border-b-0 md:border-r md:pt-0">
        {/* En el celular va arriba de la app bar (se queda pegada con ella); desde md queda fija sobre el contenido. */}
        <EnvBanner className="md:fixed md:left-64 md:right-0 md:top-0" />
        <div className="flex min-h-14 items-center gap-3 px-4 py-2 md:grid md:min-h-0 md:gap-4 md:px-6 md:pb-6 md:pt-7">
          <Link
            href="/"
            aria-label="GymBrOS Admin, inicio"
            className="flex min-h-11 w-fit items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:block md:min-h-0"
          >
            {/* La barra sigue el tema: en claro va el logo negro y lima; en oscuro, el blanco y lima. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img
              src="/brand/asset-2.svg"
              alt="GymBrOS"
              width={130}
              height={25}
              className="hidden h-5 w-auto dark:block md:h-6"
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
            <img
              src="/brand/asset-1.svg"
              alt="GymBrOS"
              width={130}
              height={25}
              className="h-5 w-auto dark:hidden md:h-6"
            />
          </Link>
          <div className="ml-auto flex items-center gap-1.5 md:ml-0 md:gap-2 md:rounded-2xl md:bg-muted md:px-3.5 md:py-3 md:ring-1 md:ring-border">
            <span className="text-xs font-bold md:text-sm">Admin</span>
            {/* En el celular el rol va en texto chico; desde md, en la pastilla lima. */}
            <span className="text-xs font-medium text-muted-foreground md:rounded-full md:bg-brand md:px-2.5 md:py-0.5 md:font-bold md:text-brand-foreground">
              {ROLE_LABEL[platformRole] ?? platformRole}
            </span>
          </div>
        </div>
        <AdminNav />
        {/* En el celular "Salir" vive en "Más". */}
        <form action="/auth/logout" method="post" className="hidden border-t px-3 py-4 md:block">
          <button
            type="submit"
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogOutIcon className="size-[18px]" />
            Salir
          </button>
        </form>
      </aside>

      {/* min-w-0: sin esto, una tabla ancha estira toda la página en el celular en vez de deslizarse. */}
      {/* Con cartel de ambiente, desde md el contenido baja el alto de la franja fija (1.75rem) para que no lo tape. */}
      <main
        id="contenido"
        className={`mx-auto w-full min-w-0 max-w-6xl flex-1 p-4 md:p-8${envLabel() ? ' md:pt-15' : ''}`}
      >
        {children}
      </main>

      {/* Sin barra en /landing: no tapa la barra "Publicar" del editor. */}
      <AdminTabBar items={tabs} hideOn={['/landing']} />
    </div>
  );
}
