import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Bell, Building2, Check, ChevronRight, Eye, LogOut, UserRound, type LucideIcon } from 'lucide-react';
import { ThemeSelect } from '@/components/theme-select';
import { createClient } from '@/lib/supabase/server';
import { signOut } from '@/server/actions/auth';
import { getGymPlan } from '@/server/gym-plan';
import { getTheme } from '@/server/theme';
import { getWorkspaces } from '@/server/workspaces';
import { navFor, ROLE_LABEL, type Role } from '../nav';

export const metadata: Metadata = { title: 'Más' };

const ROW =
  'flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring';
const LIST = 'divide-y overflow-hidden rounded-2xl border bg-card';
const GROUP_TITLE = 'px-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground';

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />;
}

function Group({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <h2 id={id} className={GROUP_TITLE}>
        {title}
      </h2>
      <ul className={LIST}>{children}</ul>
    </section>
  );
}

function Row({ href, icon, label, extra }: { href: string; icon: LucideIcon; label: string; extra?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className={ROW}>
        <RowIcon icon={icon} />
        <span className="min-w-0 flex-1 font-medium">{label}</span>
        {extra}
        <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

/** El resto del menú en el celular: lo que no entra en la barra de abajo. Ruta y Server Component, sin JS. */
export default async function MorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gyms = workspace?.staff ?? [];
  const gym = gyms.find((s) => s.slug === slug);
  if (!gym) notFound();

  const base = `/panel/${slug}`;
  const role = gym.role as Role;
  const [plan, theme] = await Promise.all([getGymPlan(gym.gym_id), getTheme()]);
  const rest = navFor(gym.role, plan).filter((item) => !item.tab?.includes(role));
  // Solicitudes vive acá para el dueño: el número de pendientes, con RLS; si falla, sin número.
  const pending = rest.some((item) => item.href === '/solicitudes')
    ? ((
        await (
          await createClient()
        )
          .from('gym_join_requests')
          .select('id', { count: 'exact', head: true })
          .eq('gym_id', gym.gym_id)
          .eq('status', 'pending')
      ).count ?? 0)
    : 0;

  // Mismos grupos que la barra lateral del escritorio, en el orden de NAV; sin grupo va en "Más herramientas".
  const groups = new Map<string, typeof rest>();
  for (const item of rest) {
    const group = item.group ?? 'Más herramientas';
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }
  // Iniciales para el cuadrito lima; Array.from para no partir un emoji en dos.
  const initials = gym.gym_name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();

  return (
    <div className="mx-auto grid w-full max-w-xl gap-6">
      <h1 className="text-2xl font-black tracking-tight">Más</h1>

      <div className="flex items-center gap-3 rounded-2xl border bg-card p-4 text-card-foreground">
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand font-black text-brand-foreground"
        >
          {initials}
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="break-words font-bold">{gym.gym_name}</span>
          <span className="text-xs text-muted-foreground">
            {ROLE_LABEL[gym.role] ?? gym.role} · @{gym.slug}
          </span>
        </span>
      </div>

      {gyms.length > 1 && (
        <Group id="mas-gimnasios" title="Tus gimnasios">
          {gyms.map((item) => {
            const active = item.slug === slug;
            return (
              <li key={item.gym_id}>
                <Link href={`/panel/${item.slug}`} aria-current={active ? 'page' : undefined} className={ROW}>
                  <RowIcon icon={Building2} />
                  <span className="min-w-0 flex-1 break-words font-medium">{item.gym_name}</span>
                  {active ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
                      <Check aria-hidden className="size-4" />
                      Activo
                    </span>
                  ) : (
                    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  )}
                </Link>
              </li>
            );
          })}
        </Group>
      )}

      {[...groups].map(([group, list], index) => (
        <Group key={group} id={`mas-grupo-${index}`} title={group}>
          {list.map((item) => (
            <Row
              key={item.href}
              href={base + item.href}
              icon={item.icon}
              label={item.label}
              extra={
                item.href === '/solicitudes' && pending > 0 ? (
                  <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-brand-foreground">
                    {pending} {pending === 1 ? 'pendiente' : 'pendientes'}
                  </span>
                ) : undefined
              }
            />
          ))}
        </Group>
      ))}

      <Group id="mas-cuenta" title="Tu cuenta">
        <Row href="/perfil" icon={UserRound} label="Mi perfil" />
        <Row href="/avisos" icon={Bell} label="Avisos" />
        {(workspace?.memberships.length ?? 0) > 0 && <Row href="/inicio" icon={Eye} label="Ver como socio" />}
        <li className="px-4 py-3">
          <ThemeSelect current={theme} />
        </li>
        <li>
          <form action={signOut}>
            <button type="submit" className={`${ROW} w-full text-left text-destructive`}>
              <LogOut aria-hidden className="size-5 shrink-0" />
              <span className="flex-1 font-medium">Cerrar sesión</span>
            </button>
          </form>
        </li>
      </Group>
    </div>
  );
}
