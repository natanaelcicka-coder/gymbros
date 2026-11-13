import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Button } from '@gymbros/ui';
import { betaOnly, canUse, type GymPlan } from '@/lib/gym-plan';

/**
 * Va en lugar del control de una función que el plan no incluye. No es un error: sin role="alert".
 * Uso: {canUse(plan, 'x') ? <Form /> : <PlanGate plan={plan} feature="x" slug={slug} isOwner={isOwner} />}
 */
export function PlanGate({
  plan,
  feature,
  slug,
  isOwner,
}: {
  plan: GymPlan | null;
  feature: string;
  slug: string;
  isOwner: boolean;
}) {
  if (canUse(plan, feature)) return null;
  const info = plan?.features[feature];
  const label = info?.label ?? 'Esta función';
  // Un Max fuera del grupo beta: "tu plan Max no incluye…" sería falso.
  if (betaOnly(plan, feature)) {
    return (
      <div className="flex max-w-md items-start gap-3 rounded-lg border p-3 text-sm">
        <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <p>
          <strong>Función en prueba.</strong> {label}: la estamos probando con un grupo de gimnasios. Te avisamos cuando
          esté disponible para tu plan.
        </p>
      </div>
    );
  }
  return (
    <div className="flex max-w-md items-start gap-3 rounded-lg border p-3 text-sm">
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="grid gap-2">
        {info?.min_plan ? (
          <p>
            {/* "Tu plan no incluye x": los nombres del catálogo mezclan singular y plural ("Sedes adicionales"). */}
            <strong>Disponible en el plan {info.min_plan}.</strong> Tu plan {plan?.plan_name ?? 'actual'} no incluye{' '}
            {label.charAt(0).toLowerCase() + label.slice(1)}.
          </p>
        ) : (
          <p>Esta función no está disponible en ningún plan por ahora.</p>
        )}
        {isOwner ? (
          info?.min_plan && (
            <Button asChild variant="outline" size="sm" className="w-fit">
              <Link href={`/panel/${slug}/plan-gymbros`}>Ver planes</Link>
            </Button>
          )
        ) : (
          <p className="text-muted-foreground">Pedile al dueño del gimnasio que cambie de plan.</p>
        )}
      </div>
    </div>
  );
}
