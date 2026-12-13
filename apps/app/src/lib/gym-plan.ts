// Funciones y límites del plan del gimnasio (my_gym_plan). Son cantidades, no dinero.

export type GymPlanLimit = { used: number; max: number | null }; // max null = sin tope

export type GymPlan = {
  plan_code: string | null;
  plan_name: string | null;
  early_access: boolean; // grupo beta con efecto (solo vale en un plan que incluye early_access)
  features: Record<string, { enabled: boolean; label: string; beta: boolean; min_plan: string | null }>;
  limits: { members: GymPlanLimit; staff: GymPlanLimit; branches: GymPlanLimit; csv_exports_today: GymPlanLimit };
};

/** ¿El plan incluye la función? Sin plan (la RPC falló) no se ofrece: la RPC igual frena. */
export function canUse(plan: GymPlan | null, code: string): boolean {
  return plan?.features[code]?.enabled === true;
}

/** ¿La función está en prueba y este plan la tendría si no fuera beta? (un Max fuera del grupo beta) */
export function betaOnly(plan: GymPlan | null, code: string): boolean {
  const info = plan?.features[code];
  return info?.beta === true && !info.enabled && canUse(plan, 'early_access');
}

/**
 * ¿Puede exportar CSV? Con la función, o en solo lectura por exceso de socios aunque sea Free, para llevarse
 * sus datos (la misma regla que private.assert_export_slot).
 */
export function canExport(plan: GymPlan | null, writeBlock: string | null | undefined): boolean {
  return canUse(plan, 'csv_export') || writeBlock === 'over_limit';
}

/** Aviso desde el 90 % (misma regla que Plan GymBrOS). */
export function nearLimit(used: number, max: number | null): boolean {
  return max !== null && used >= Math.ceil(max * 0.9);
}

export function atLimit(used: number, max: number | null): boolean {
  return max !== null && used >= max;
}

/** Por encima del tope (al bajar de plan o al terminar la prueba, lo que había queda): no se suma más. */
export function overLimit(used: number, max: number | null): boolean {
  return max !== null && used > max;
}
