// Ficha de una cadena: titular y sus gimnasios con plan, suscripción y socios. Sin plata (§2.7).
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDate, gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { BackLink, PageHeader, StatTile, StatusPill, TableCard } from '@/components/admin-ui';
import { requirePlatformStaff } from '@/server/guard';
import { GymCell, GymStatusPill, PlanChip, SubscriptionPill } from '../../gimnasios/gym-pills';

export const metadata: Metadata = { title: 'Cadena' };

type ChainGym = {
  gym_id: string;
  name: string;
  slug: string;
  status: string;
  plan_code: string | null;
  effective_plan_code: string;
  subscription_status: string | null;
  active_members: number;
  share_level: 'members' | 'members_money';
  joined_at: string;
  is_home: boolean;
};

type Chain = {
  chain_id: string;
  name: string;
  status: 'active' | 'closed';
  created_at: string;
  closed_at: string | null;
  home_gym_id: string;
  holder: { user_id: string; display_name: string | null; email: string | null } | null;
  staff_count: number;
  gyms: ChainGym[];
};

// Qué ve la cadena de cada gimnasio (lo decide el dueño de ese gimnasio). Es un permiso, no un monto.
const SHARE_LABEL: Record<ChainGym['share_level'], string> = {
  members: 'Socios',
  members_money: 'Socios y cobros',
};

const day = (value: string) => formatDate(gymToday(new Date(value)));

/** Plan del gimnasio; con cortesía u otro plan efectivo, se aclara cuál vale hoy. */
function Plan({ gym, planName }: { gym: ChainGym; planName: Map<string, string> }) {
  const name = (code: string | null) => (code ? (planName.get(code) ?? code) : 'Sin plan');
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <PlanChip>{name(gym.plan_code)}</PlanChip>
      {gym.effective_plan_code !== gym.plan_code && (
        <span className="text-xs text-muted-foreground">Hoy usa {name(gym.effective_plan_code)}</span>
      )}
    </div>
  );
}

function HomeBadge() {
  return (
    <span className="inline-flex w-fit items-center whitespace-nowrap rounded-full border border-brand bg-accent px-2.5 py-0.5 text-xs font-semibold text-foreground">
      Del titular
    </span>
  );
}

export default async function ChainDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requirePlatformStaff();
  const [{ data, error }, planRows] = await Promise.all([
    supabase.rpc('admin_get_chain', { p_chain_id: id }),
    supabase.from('saas_plans').select('code, name'),
  ]);
  if (error || !data) notFound();
  const chain = data as unknown as Chain;
  const planName = new Map((planRows.data ?? []).map((plan) => [plan.code, plan.name]));
  // Socios es un conteo, no plata: se puede sumar acá.
  const members = chain.gyms.reduce((sum, gym) => sum + gym.active_members, 0);
  const holder = chain.holder
    ? chain.holder.display_name?.trim() || chain.holder.email || 'Sin nombre'
    : 'Sin titular activo';

  return (
    <div className="grid gap-6">
      <BackLink href="/cadenas">Cadenas</BackLink>

      <PageHeader
        eyebrow="Cadena"
        title={chain.name}
        description={
          chain.status === 'closed' && chain.closed_at
            ? `Creada el ${day(chain.created_at)} y cerrada el ${day(chain.closed_at)}.`
            : `Creada el ${day(chain.created_at)}.`
        }
        actions={
          chain.status === 'active' ? (
            <StatusPill tone="success">Activa</StatusPill>
          ) : (
            <StatusPill tone="neutral">Cerrada</StatusPill>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile tone="hero" label="Socios activos" value={members} hint="Sumando todos sus gimnasios" />
        <StatTile label="Gimnasios" value={chain.gyms.length} hint="Cada uno paga su propio plan" />
        <StatTile
          label="Titular"
          value={<span className="text-2xl">{holder}</span>}
          hint={chain.holder?.email && <span className="[overflow-wrap:anywhere]">{chain.holder.email}</span>}
        />
        <StatTile
          label="Personas de la cadena"
          value={chain.staff_count}
          hint="Titular, dueños y supervisores activos"
        />
      </div>

      {chain.gyms.length === 0 ? (
        <p className="rounded-3xl border border-dashed bg-card px-5 py-8 text-center text-sm text-muted-foreground">
          {chain.status === 'closed'
            ? 'La cadena está cerrada: sus gimnasios quedaron sueltos.'
            : 'Esta cadena no tiene gimnasios.'}
        </p>
      ) : (
        <>
          {/* Celular: una tarjeta por gimnasio en un solo contenedor. */}
          <ul
            aria-label="Gimnasios de la cadena"
            className="divide-y overflow-hidden rounded-2xl border bg-card md:hidden"
          >
            {chain.gyms.map((gym) => (
              <li key={gym.gym_id} className="grid gap-2 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <GymCell id={gym.gym_id} name={gym.name} slug={gym.slug} />
                  <span className="grid shrink-0 text-right text-xs tabular-nums">
                    <span className="text-base font-bold">{gym.active_members}</span>
                    <span className="text-muted-foreground">socios activos</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {gym.is_home && <HomeBadge />}
                  <Plan gym={gym} planName={planName} />
                  {gym.subscription_status && <SubscriptionPill status={gym.subscription_status} />}
                  {gym.status !== 'active' && <GymStatusPill status={gym.status} />}
                </div>
                <p className="text-xs text-muted-foreground">
                  Comparte: {SHARE_LABEL[gym.share_level]} · en la cadena desde el {day(gym.joined_at)}
                </p>
              </li>
            ))}
          </ul>

          <TableCard
            className="hidden md:grid"
            title="Gimnasios de la cadena"
            description="El primero es el del titular: su plan decide si la cadena se puede modificar."
          >
            <TableHeader>
              <TableRow>
                <TableHead>Gimnasio</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Suscripción</TableHead>
                <TableHead>Comparte</TableHead>
                <TableHead>En la cadena desde</TableHead>
                <TableHead className="text-right">Socios activos</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {chain.gyms.map((gym) => (
                <TableRow key={gym.gym_id}>
                  <TableCell>
                    <div className="grid gap-1.5">
                      <GymCell id={gym.gym_id} name={gym.name} slug={gym.slug} />
                      {gym.is_home && <HomeBadge />}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Plan gym={gym} planName={planName} />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {gym.subscription_status ? <SubscriptionPill status={gym.subscription_status} /> : '—'}
                      {gym.status !== 'active' && <GymStatusPill status={gym.status} />}
                    </div>
                  </TableCell>
                  <TableCell>{SHARE_LABEL[gym.share_level]}</TableCell>
                  <TableCell className="tabular-nums">{day(gym.joined_at)}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{gym.active_members}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </TableCard>
        </>
      )}
    </div>
  );
}
