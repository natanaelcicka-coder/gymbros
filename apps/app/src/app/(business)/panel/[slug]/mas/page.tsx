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

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
      <Icon aria-hidden className="size-5" />
    </span>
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

  return (
    <div className="mx-auto grid w-full max-w-xl gap-6">
      <h1 className="sr-only">Más</h1>

      <div className="grid gap-2 rounded-3xl bg-brand p-5 text-brand-foreground">
        <p className="break-words text-xl font-bold">{gym.gym_name}</p>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="opacity-80">@{gym.slug}</span>
          <span className="rounded-full bg-brand-foreground px-2.5 py-0.5 text-xs font-bold text-brand">
            {ROLE_LABEL[gym.role] ?? gym.role}
          </span>
        </p>
      </div>

      {rest.length > 0 && (
        <section aria-labelledby="mas-gimnasio" className="grid gap-2">
          <h2 id="mas-gimnasio" className="px-1 text-sm font-semibold text-muted-foreground">
            Gimnasio
          </h2>
          <ul className={LIST}>
            {rest.map((item) => (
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
          </ul>
        </section>
      )}

      {gyms.length > 1 && (
        <section aria-labelledby="mas-gimnasios" className="grid gap-2">
          <h2 id="mas-gimnasios" className="px-1 text-sm font-semibold text-muted-foreground">
            Tus gimnasios
          </h2>
          <ul className={LIST}>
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
          </ul>
        </section>
      )}

      <section aria-labelledby="mas-cuenta" className="grid gap-2">
        <h2 id="mas-cuenta" className="px-1 text-sm font-semibold text-muted-foreground">
          Tu cuenta
        </h2>
        <ul className={LIST}>
          <Row href="/perfil" icon={UserRound} label="Mi perfil" />
          <Row href="/avisos" icon={Bell} label="Avisos" />
          {(workspace?.memberships.length ?? 0) > 0 && <Row href="/inicio" icon={Eye} label="Ver como socio" />}
          <li className="px-4 py-3">
            <ThemeSelect current={theme} />
          </li>
          <li>
            <form action={signOut}>
              <button type="submit" className={`${ROW} w-full text-left text-destructive`}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
                  <LogOut aria-hidden className="size-5" />
                </span>
                <span className="flex-1 font-medium">Cerrar sesión</span>
              </button>
            </form>
          </li>
        </ul>
      </section>
    </div>
  );
}
