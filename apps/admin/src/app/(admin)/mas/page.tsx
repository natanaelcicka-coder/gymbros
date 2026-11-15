import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/admin-ui';
import { type AdminNavItem, canSee, GROUPS, isTab } from '@/components/admin-nav-items';
import { ChevronRightIcon, LogOutIcon } from '@/components/status-icons';
import { ThemeSelect } from '@/components/theme-select';
import { requirePlatformStaff } from '@/server/guard';
import { getTheme } from '@/server/theme';

export const metadata: Metadata = { title: 'Más' };

// Celular: filas pegadas con divisor y anillo adentro (el grupo recorta); desde md, lo de antes.
const rowClass =
  'flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 max-md:focus-visible:ring-inset focus-visible:ring-ring md:rounded-2xl md:px-3';

const groupBox = 'overflow-hidden rounded-2xl border bg-card md:overflow-visible md:rounded-3xl md:p-1.5';

const iconBox = 'grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground';

function Row({ item, hint }: { item: AdminNavItem; hint?: string }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} className={rowClass}>
      <span className={iconBox}>
        <Icon className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="font-semibold">{item.label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
      <ChevronRightIcon className="size-4 text-muted-foreground" />
    </Link>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="px-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground md:text-xs md:font-semibold md:tracking-[0.18em]">
        {title}
      </h2>
      <div className={groupBox}>{children}</div>
    </section>
  );
}

/** "Más" del celular: lo que no entra en la barra de abajo, por grupos y filtrado por rol. En escritorio sobra (está la barra lateral), pero funciona igual. */
export default async function MorePage() {
  const { platformRole } = await requirePlatformStaff();
  const theme = await getTheme();

  const emergency = GROUPS.flatMap((group) => group.items).find((item) => item.href === '/emergencia');
  const groups = GROUPS.map((group) => ({
    title: group.title,
    items: group.items.filter(
      (item) => item.href !== '/emergencia' && canSee(item, platformRole) && !isTab(item, platformRole),
    ),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="grid gap-6">
      <PageHeader title="Más" />

      {/* Emergencia primero y marcada en rojo (ícono + texto, no solo color): solo para superadmin. */}
      {emergency && canSee(emergency, platformRole) && (
        <div className={`${groupBox} border-2 border-destructive/50`}>
          <Row item={emergency} hint="Acceso por tiempo limitado" />
        </div>
      )}

      {groups.map((group) => (
        <Group key={group.title} title={group.title}>
          <ul className="divide-y md:grid md:divide-y-0">
            {group.items.map((item) => (
              <li key={item.href}>
                <Row item={item} />
              </li>
            ))}
          </ul>
        </Group>
      ))}

      <Group title="Tu cuenta">
        <div className="divide-y md:grid md:gap-1.5 md:divide-y-0">
          <div className="px-4 py-3 md:px-3 md:py-2">
            <ThemeSelect current={theme} />
          </div>
          <form action="/auth/logout" method="post">
            <button type="submit" className={rowClass}>
              <span className={iconBox}>
                <LogOutIcon className="size-5" />
              </span>
              <span className="flex-1 font-semibold">Salir</span>
            </button>
          </form>
        </div>
      </Group>
    </div>
  );
}
