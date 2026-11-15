// Insignias del socio. Se calculan con lo que ya hay (entrenamientos, antigüedad, racha y mes): no se guardan.
export const VISIT_GOALS = [1, 10, 25, 50, 100, 250, 500] as const;
export const TENURE_GOALS = [1, 3, 6, 12, 24, 36] as const;
// La racha sale de las últimas 8 semanas que ya trae Inicio: más de 8 no se puede medir.
export const STREAK_GOALS = [2, 4, 8] as const;
export const MONTH_GOALS = [4, 8, 12, 20] as const;

export type MedalTrack = {
  /** La meta más alta ya alcanzada (el número de la insignia), o null si todavía ninguna. */
  level: number | null;
  next: { goal: number; missing: number; progress: number } | null;
};

export function medalTrack(goals: readonly number[], value: number): MedalTrack {
  const earned = goals.filter((goal) => value >= goal);
  const level = earned.at(-1) ?? null;
  const goal = goals[earned.length];
  if (goal === undefined) return { level, next: null };
  const from = level ?? 0;
  return { level, next: { goal, missing: goal - value, progress: (value - from) / (goal - from) } };
}
