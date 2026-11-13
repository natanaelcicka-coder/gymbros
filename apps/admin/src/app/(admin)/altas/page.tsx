import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@gymbros/ui';
import {
  ActionLink,
  EmptyState,
  FilterChips,
  Notice,
  PageHeader,
  Panel,
  StatTile,
  TableCard,
} from '@/components/admin-ui';
import { BuildingIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { GymCell, PlanChip, SubscriptionPill } from '../gimnasios/gym-pills';
import { codeChipClass } from '../promociones/promo-status';

export const metadata: Metadata = { title: 'Altas' };

type Funnel = {
  since: string;
  created: number;
  with_plan: number;
  with_member: number;
  with_checkin: number;
  with_linked_member: number;
  paid: number;
  trialing: number;
  with_promo: number;
  recent: {
    gym_id: string;
    name: string;
    slug: string;
    created_at: string;
    plan_code: string | null;
    plan_name: string | null;
    status: string | null;
    step: string;
    promo_code: string | null;
  }[];
};

const STEP_LABEL: Record<string, string> = {
  alta: 'Alta',
  plan: 'Primer plan',
  socio: 'Primer socio',
  checkin: 'Primer check-in',
  pago: 'Plan pago',
};

const RANGES = [30, 90];

export default async function SignupsPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const { dias } = await searchParams;
  const days = dias === '90' ? 90 : 30;
  const { supabase } = await requirePlatformStaff();
  const { data, error } = await supabase.rpc('admin_signup_funnel', { p_days: days });
  const funnel = data as unknown as Funnel | null;

  const steps: [string, number][] = funnel
    ? [
        ['Alta', funnel.created],
        ['Primer plan', funnel.with_plan],
        ['Primer socio', funnel.with_member],
        ['Primer check-in', funnel.with_checkin],
        ['Plan pago', funnel.paid],
      ]
    : [];
  // Porcentaje de gimnasios, no de plata: se puede contar en JS.
  const percent = (n: number) => (funnel?.created ? Math.round((n / funnel.created) * 100) : 0);
  const since = funnel ? formatDate(gymToday(new Date(funnel.since))) : '';

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Altas"
        description="Gimnasios que se dieron de alta y hasta qué paso llegaron. Solo conteos, sin datos de socios."
        actions={
          <FilterChips
            label="Período"
            items={RANGES.map((range) => ({
              href: range === 30 ? '/altas' : `/altas?dias=${range}`,
              label: `Últimos ${range} días`,
              active: range === days,
            }))}
          />
        }
      />

      {error || !funnel ? (
        <Notice tone="danger">
          No pudimos traer las altas.{' '}
          <Link href={`/altas?dias=${days}`} className="font-semibold underline underline-offset-4">
            Probá de nuevo
          </Link>
          .
        </Notice>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile tone="hero" label="Altas" value={funnel.created} hint={`Desde el ${since}`} />
            <StatTile label="En prueba ahora" value={funnel.trialing} hint="Gimnasios usando la prueba gratis." />
            <StatTile label="Usaron código" value={funnel.with_promo} hint="Entraron con una promoción." />
            <StatTile
              label="Con un socio en la app"
              value={funnel.with_linked_member}
              hint="Al menos un socio vinculado."
            />
          </div>

          <Panel
            title={`Embudo desde el ${since}`}
            description="Cuántos gimnasios llegaron a cada paso, sobre el total de altas."
          >
            {funnel.created === 0 ? (
              <p className="text-sm text-muted-foreground">No hubo altas en este período.</p>
            ) : (
              <ol className="grid gap-4">
                {steps.map(([label, count], index) => (
                  <li key={label} className="grid gap-2 sm:grid-cols-[11rem_1fr] sm:items-center sm:gap-4">
                    <div className="flex items-baseline justify-between gap-3 text-sm sm:grid sm:justify-start sm:gap-0.5">
                      <span className="font-semibold">
                        <span className="mr-1.5 text-xs tabular-nums text-muted-foreground">{index + 1}.</span>
                        {label}
                      </span>
                      <span className="tabular-nums">
                        <span className="font-bold">{count}</span>{' '}
                        <span className="text-muted-foreground">({percent(count)} %)</span>
                      </span>
                    </div>
                    {/* La barra repite el porcentaje que ya dice el texto: es decorativa. */}
                    <div aria-hidden className="h-10 overflow-hidden rounded-full bg-muted">
                      {count > 0 && (
                        <div
                          className="flex h-full items-center justify-end rounded-full bg-[#0b0b0b] px-4 text-sm font-black tabular-nums text-brand"
                          style={{ width: `max(${percent(count)}%, 4rem)` }}
                        >
                          {percent(count)} %
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {funnel.recent.length === 0 ? (
            <EmptyState
              icon={<BuildingIcon />}
              title="Todavía no hay altas en este período."
              action={
                days === 30 && (
                  <ActionLink href="/altas?dias=90" variant="outline">
                    Ver los últimos 90 días
                  </ActionLink>
                )
              }
            >
              Cuando un dueño se dé de alta en /empezar, aparece acá con el paso al que llegó.
            </EmptyState>
          ) : (
            <TableCard
              title="Altas recientes"
              description="Los últimos gimnasios que se sumaron y hasta dónde llegaron."
            >
              <TableHeader>
                <TableRow>
                  <TableHead>Gimnasio</TableHead>
                  <TableHead>Alta</TableHead>
                  <TableHead>Paso alcanzado</TableHead>
                  <TableHead>Plan / estado</TableHead>
                  <TableHead>Código</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {funnel.recent.map((row) => (
                  <TableRow key={row.gym_id}>
                    <TableCell>
                      <GymCell id={row.gym_id} name={row.name} slug={row.slug} />
                    </TableCell>
                    {/* La fecha del alta en hora de Argentina, no en UTC. */}
                    <TableCell className="tabular-nums">{formatDate(gymToday(new Date(row.created_at)))}</TableCell>
                    <TableCell>
                      {/* El último paso (plan pago) va en lima: es la meta del embudo. */}
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${row.step === 'pago' ? 'bg-brand text-brand-foreground' : 'bg-muted'}`}
                      >
                        {STEP_LABEL[row.step] ?? row.step}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {row.plan_code ? (
                          <PlanChip>{row.plan_name ?? row.plan_code}</PlanChip>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                        {row.status && <SubscriptionPill status={row.status} />}
                      </div>
                    </TableCell>
                    <TableCell>
                      {row.promo_code ? (
                        <span className={cn(codeChipClass, 'py-0.5 text-xs')}>{row.promo_code}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </TableCard>
          )}
        </>
      )}
    </div>
  );
}
