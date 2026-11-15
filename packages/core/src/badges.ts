// Insignias del socio: nombres y textos, compartidos por la App y los emails. Las metas viven en la base
// (private.badge_goals): acá solo se dice cada nivel en palabras.
export const BADGES = [
  'visits',
  'tenure',
  'streak',
  'month',
  'early',
  'late',
  'weekend',
  'comeback',
  'punctual',
] as const;
export type BadgeKey = (typeof BADGES)[number];

export const BADGE_NAME: Record<BadgeKey, string> = {
  visits: 'Entrenamientos',
  tenure: 'Antigüedad',
  streak: 'Racha semanal',
  month: 'Este mes',
  early: 'Madrugador',
  late: 'Nocturno',
  weekend: 'Fin de semana',
  comeback: '¡Volviste!',
  punctual: 'Pago puntual',
};

export const isBadge = (value: unknown): value is BadgeKey =>
  typeof value === 'string' && (BADGES as readonly string[]).includes(value);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** El nivel en palabras: "25 entrenamientos", "1 año", "3 cuotas al día seguidas". */
export function badgeLevelLabel(badge: BadgeKey, level: number): string {
  switch (badge) {
    case 'visits':
      return plural(level, 'entrenamiento', 'entrenamientos');
    case 'tenure':
      return level < 12 ? plural(level, 'mes', 'meses') : plural(level / 12, 'año', 'años');
    case 'streak':
      return plural(level, 'semana seguida', 'semanas seguidas');
    case 'month':
      return `${plural(level, 'entrenamiento', 'entrenamientos')} en el mes`;
    case 'early':
      return `${plural(level, 'entrenamiento', 'entrenamientos')} antes de las 8`;
    case 'late':
      return `${plural(level, 'entrenamiento', 'entrenamientos')} después de las 21`;
    case 'weekend':
      return `${plural(level, 'entrenamiento', 'entrenamientos')} de fin de semana`;
    case 'comeback':
      return 'Volviste a entrenar después de un mes';
    case 'punctual':
      return plural(level, 'cuota pagada a tiempo seguida', 'cuotas pagadas a tiempo seguidas');
  }
}

/** El nivel corto, para la pastilla de la insignia: "25", "1 año", "4 sem". */
export function badgeShort(badge: BadgeKey, level: number): string {
  if (badge === 'tenure') return level < 12 ? `${level} m` : plural(level / 12, 'año', 'años');
  if (badge === 'streak') return `${level} sem`;
  if (badge === 'comeback') return `×${level}`;
  return String(level);
}
