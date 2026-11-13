// Funciones y límites del plan del gimnasio (my_gym_plan). Son cantidades, no dinero.

export type GymPlanLimit = { used: number; max: number | null }; // max null = sin tope

export type GymPlan = {
  plan_code: string | null;
  plan_name: string | null;
  features: Record<string, { enabled: boolean; label: string; min_plan: string | null }>;
  limits: { members: GymPlanLimit; staff: GymPlanLimit; branches: GymPlanLimit };
};

/** ¿El plan incluye la función? Sin plan (la RPC falló) no se ofrece: la RPC igual frena. */
export function canUse(plan: GymPlan | null, code: string): boolean {
  return plan?.features[code]?.enabled === true;
}

/** Aviso desde el 90 % (misma regla que Plan GymBrOS). */
export function nearLimit(used: number, max: number | null): boolean {
  return max !== null && used >= Math.ceil(max * 0.9);
}

export function atLimit(used: number, max: number | null): boolean {
  return max !== null && used >= max;
}
