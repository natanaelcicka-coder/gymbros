import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMoney, pricingMatches } from '@gymbros/core';
import { cn } from '@gymbros/ui';
import { EmptyState, Notice, PageHeader, Panel, StatusPill } from '@/components/admin-ui';
import { OkIcon, TagIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { freshPricingPlans, readLanding } from '@/server/landing';
import { BetaForm, FeatureForm, PlanForm } from './plan-forms';

export const metadata: Metadata = { title: 'Planes SaaS' };

type Plan = {
  code: string;
  name: string;
  max_active_members: number | null;
  max_staff: number | null;
  max_branches: number | null;
  max_csv_exports_per_day: number | null;
  monthly_price: string;
};

/** ¿La landing publicada muestra lo mismo que estos planes? null si no se pudo comparar. */
async function landingInSync(supabase: Awaited<ReturnType<typeof requirePlatformStaff>>['supabase']) {
  try {
    const [published, fresh] = await Promise.all([readLanding(supabase), freshPricingPlans(supabase)]);
    return pricingMatches(published.pricing.plans, fresh);
  } catch {
    return null;
  }
}

const limit = (value: number | null) => (value === null ? 'Sin límite' : value.toLocaleString('es-AR'));

export default async function PlansPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const [plansResult, featuresResult, catalogResult, inSync] = await Promise.all([
    supabase
      .from('saas_plans')
      .select('code, name, max_active_members, max_staff, max_branches, max_csv_exports_per_day, monthly_price')
      .order('sort_order'),
    supabase.from('saas_plan_features').select('plan_code, feature, enabled'),
    supabase.from('saas_features').select('code, label, beta').order('sort_order'),
    // Solo superadmin puede leer la landing publicada: para el resto el aviso sería una falsa alarma.
    platformRole === 'superadmin' ? landingInSync(supabase) : null,
  ]);

  const plans = (plansResult.data as Plan[] | null) ?? [];
  const features = featuresResult.data ?? [];
  const catalog = catalogResult.data ?? [];
  const canEdit = platformRole === 'superadmin';

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Planes SaaS"
        description="Límites y funciones de cada plan. Los cambios rigen para todos los gimnasios del plan."
      />

      {!canEdit && <Notice tone="info">Solo un superadmin puede editar los planes.</Notice>}
      {inSync === false && (
        <Notice tone="warning">
          La landing muestra precios o límites que no coinciden con estos planes.{' '}
          <Link className="font-semibold underline" href="/landing#pricing">
            Revisá los precios y volvé a publicar.
          </Link>
        </Notice>
      )}

      {plansResult.error || featuresResult.error || catalogResult.error ? (
        <Notice tone="danger">No pudimos traer los planes. Recargá la página para probar de nuevo.</Notice>
      ) : plans.length === 0 ? (
        <EmptyState icon={<TagIcon />} title="Todavía no hay planes">
          Los planes se cargan con las migraciones de la base. Si ves esto, falta aplicarlas.
        </EmptyState>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {/* De a dos: con tres por fila el precio largo se corta y el cuarto plan queda solo abajo. */}
          {plans.map((plan) => {
            const enabled = features
              .filter((row) => row.plan_code === plan.code && row.enabled)
              .map((row) => row.feature);
            // Max es el plan destacado: tarjeta negra con lima (los tokens de .dark ajustan textos y campos).
            const featured = plan.code === 'max';
            return (
              <section
                key={plan.code}
                aria-labelledby={`plan-${plan.code}`}
                className={cn(
                  'relative isolate grid min-w-0 gap-5 overflow-hidden rounded-3xl border bg-card p-5 text-card-foreground',
                  featured && 'dark border-brand/50 bg-background text-foreground',
                )}
              >
                {featured && (
                  <div
                    aria-hidden
                    className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-brand/15 blur-3xl"
                  />
                )}
                <div className="grid gap-2">
                  <h2 id={`plan-${plan.code}`} className="text-xl font-black uppercase tracking-tight">
                    {plan.name}
                  </h2>
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className={cn('text-4xl font-black tracking-tight tabular-nums', featured && 'text-brand')}>
                      {formatMoney(plan.monthly_price)}
                    </span>
                    <span className="text-sm text-muted-foreground">por mes</span>
                  </p>
                </div>

                <dl className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['Socios', plan.max_active_members],
                      ['Equipo', plan.max_staff],
                      ['Sedes', plan.max_branches],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="grid gap-0.5 rounded-2xl bg-muted p-3">
                      <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        {label}
                      </dt>
                      <dd className="text-lg font-bold tabular-nums">{limit(value)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-sm">
                  <span className="text-muted-foreground">Exportaciones por día: </span>
                  <span className="font-semibold">
                    {enabled.includes('csv_export') ? limit(plan.max_csv_exports_per_day) : 'No incluye'}
                  </span>
                </p>

                {canEdit ? (
                  <>
                    <FeatureForm code={plan.code} enabled={enabled} catalog={catalog} />
                    <PlanForm plan={plan} />
                  </>
                ) : (
                  <div className="grid gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                      Funciones incluidas
                    </h3>
                    <ul className="grid gap-1.5 text-sm">
                      {catalog.map((feature) =>
                        enabled.includes(feature.code) ? (
                          <li key={feature.code} className="flex items-center gap-2">
                            <OkIcon className={cn('size-4', featured ? 'text-brand' : 'text-success')} />
                            {feature.label}
                          </li>
                        ) : (
                          <li key={feature.code} className="flex items-center gap-2 text-muted-foreground">
                            <span aria-hidden className="w-4 text-center">
                              –
                            </span>
                            <span className="line-through">{feature.label}</span>
                            <span className="sr-only">(no incluida)</span>
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {catalog.length > 0 && (
        <Panel
          title="Funciones en beta"
          description="Una función en beta la ven solo los gimnasios Max del grupo beta (se marca en la ficha del gimnasio) y no aparece en lo incluido de la landing. Al sacarla del beta la tienen todos los planes que la incluyen."
        >
          <ul className="grid gap-3">
            {catalog.map((feature) => (
              <li key={feature.code} className="grid gap-2 border-t pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{feature.label}</span>
                  <StatusPill tone={feature.beta ? 'warning' : 'success'}>
                    {feature.beta ? 'Beta' : 'Abierta'}
                  </StatusPill>
                </div>
                {canEdit && <BetaForm feature={feature} beta={feature.beta} />}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
