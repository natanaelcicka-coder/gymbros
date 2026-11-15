import { CalendarCheck, CalendarHeart, Dumbbell, Flame, type LucideIcon } from 'lucide-react';
import { monthsSince } from '@gymbros/core';
import { BadgeShield, type BadgeColors } from '@/components/medal';
import { MONTH_GOALS, STREAK_GOALS, TENURE_GOALS, VISIT_GOALS, medalTrack, type MedalTrack } from '@/lib/medals';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const tenureLabel = (m: number) => (m < 12 ? plural(m, 'mes', 'meses') : plural(m / 12, 'año', 'años'));

// Un color por insignia, fijo en los dos temas: el emblema es un dibujo, no parte de la interfaz.
const LIME: BadgeColors = { ring: '#2a3311', ray: '#c8f032', rayAlt: '#b3d92a', core: '#f4fbd9', ink: '#2a3311' };
const ORANGE: BadgeColors = { ring: '#5c1a0a', ray: '#ff5c34', rayAlt: '#f0491f', core: '#ffe6de', ink: '#5c1a0a' };
const GOLD: BadgeColors = { ring: '#5a3a00', ray: '#fbbf24', rayAlt: '#eaa910', core: '#fff3d1', ink: '#5a3a00' };
const SKY: BadgeColors = { ring: '#0c3442', ray: '#38bdf8', rayAlt: '#1fa8e6', core: '#e0f4fd', ink: '#0c3442' };

type Badge = {
  name: string;
  Icon: LucideIcon;
  colors: BadgeColors;
  track: MedalTrack;
  first: number;
  /** El número de la pastilla. */
  short: (goal: number) => string;
  /** La meta dicha en palabras ("25 entrenamientos"). */
  label: (goal: number) => string;
};

/** Insignias de Inicio: una por categoría, con su nivel y una barrita hacia el siguiente. */
export function MedalsCard({
  visits,
  memberSince,
  today,
  streak,
  thisMonth,
}: {
  visits: number;
  memberSince: string;
  today: string;
  streak: number;
  thisMonth: number;
}) {
  const badges: Badge[] = [
    {
      name: 'Entrenamientos',
      Icon: Dumbbell,
      colors: LIME,
      track: medalTrack(VISIT_GOALS, visits),
      first: VISIT_GOALS[0],
      short: String,
      label: (g) => plural(g, 'entrenamiento', 'entrenamientos'),
    },
    {
      name: 'Antigüedad',
      Icon: CalendarHeart,
      colors: ORANGE,
      track: medalTrack(TENURE_GOALS, monthsSince(memberSince, today)),
      first: TENURE_GOALS[0],
      short: (g) => (g < 12 ? `${g} m` : plural(g / 12, 'año', 'años')),
      label: tenureLabel,
    },
    {
      name: 'Racha semanal',
      Icon: Flame,
      colors: GOLD,
      track: medalTrack(STREAK_GOALS, streak),
      first: STREAK_GOALS[0],
      short: (g) => `${g} sem`,
      label: (g) => plural(g, 'semana seguida', 'semanas seguidas'),
    },
    {
      name: 'Este mes',
      Icon: CalendarCheck,
      colors: SKY,
      track: medalTrack(MONTH_GOALS, thisMonth),
      first: MONTH_GOALS[0],
      short: String,
      label: (g) => `${plural(g, 'entrenamiento', 'entrenamientos')} en el mes`,
    },
  ];
  const earned = badges.filter((b) => b.track.level !== null).length;

  return (
    <section aria-labelledby="insignias-titulo" className="grid gap-5 rounded-3xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="insignias-titulo" className="text-lg font-semibold">
          Tus insignias
        </h2>
        <span className="text-xs text-muted-foreground">
          {earned} de {badges.length}
        </span>
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
        {badges.map(({ name, Icon, colors, track, first, short, label }) => {
          const level = track.level;
          const next = track.next;
          const summary = [
            level === null ? 'todavía no la ganaste' : `nivel ${label(level)}`,
            next ? `próxima: ${label(next.goal)}` : 'nivel máximo',
          ].join('. ');
          return (
            <li
              key={name}
              aria-label={`${name}: ${summary}.`}
              className="grid content-start justify-items-center gap-2"
            >
              <span className="w-full max-w-36">
                <BadgeShield Icon={Icon} colors={colors} value={short(level ?? first)} earned={level !== null} />
              </span>
              <span aria-hidden className="text-center text-sm font-semibold leading-tight">
                {name}
              </span>
              <span aria-hidden className="grid w-full justify-items-center gap-1">
                <span className="h-1.5 w-full max-w-24 overflow-hidden rounded-full bg-muted">
                  {/* Un mínimo visible: en 0 % la barra vacía parece rota. */}
                  <span
                    className="block h-full rounded-full bg-highlight"
                    style={{ width: `${next ? Math.max(6, next.progress * 100) : 100}%` }}
                  />
                </span>
                <span className="whitespace-nowrap text-center text-xs text-muted-foreground">
                  {next ? `Faltan ${next.missing} para ${short(next.goal)}` : '¡Completa!'}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
