import type { Metadata } from 'next';
import { requirePlatformStaff } from '@/server/guard';
import { FeatureForm, PlanForm } from './plan-forms';

export const metadata: Metadata = { title: 'Planes SaaS' };

type Plan = {
  code: string;
  name: string;
  max_active_members: number | null;
  max_staff: number | null;
  max_branches: number | null;
  monthly_price: string;
};

export default async function PlansPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const [plansResult, featuresResult] = await Promise.all([
    supabase
      .from('saas_plans')
      .select('code, name, max_active_members, max_staff, max_branches, monthly_price')
      .order('sort_order'),
    supabase.from('saas_plan_features').select('plan_code, feature, enabled'),
  ]);

  const plans = (plansResult.data as Plan[] | null) ?? [];
  const features = featuresResult.data ?? [];
  const canEdit = platformRole === 'superadmin';

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Planes SaaS</h1>
        <p className="text-sm text-muted-foreground">
          Límites y funciones de cada plan. Los cambios rigen para todos los gimnasios del plan.
        </p>
      </div>

      {!canEdit && <p className="text-sm text-muted-foreground">Solo un superadmin puede editar los planes.</p>}

      {plans.map((plan) => {
        const enabled = features.filter((row) => row.plan_code === plan.code && row.enabled).map((row) => row.feature);
        return (
          <section key={plan.code} className="grid gap-2">
            <h2 className="text-lg font-medium">{plan.name}</h2>
            {canEdit && (
              <>
                <PlanForm plan={plan} />
                <details>
                  <summary className="cursor-pointer text-sm underline">Funciones incluidas</summary>
                  <div className="mt-2">
                    <FeatureForm code={plan.code} enabled={enabled} />
                  </div>
                </details>
              </>
            )}
            {!canEdit && (
              <p className="text-sm text-muted-foreground">
                Socios: {plan.max_active_members ?? 'sin límite'} · Funciones: {enabled.join(', ') || 'ninguna'}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
