import { BADGE_NAME, badgeLevelLabel, badgeShort } from '@gymbros/core';
import { BadgeShield } from '@/components/medal';
import { BADGE_ART } from '@/lib/badge-art';
import type { BadgeRow } from '@/lib/badges';

/** Insignias de Inicio: una por categoría, con su nivel y una barrita hacia el siguiente. Los datos salen de my_badges. */
export function MedalsCard({ badges }: { badges: BadgeRow[] }) {
  const earned = badges.filter((b) => b.level !== null).length;

  return (
    // scroll-mt: el mail y el aviso traen a #insignias; la barra fija de arriba no tapa el título.
    <section
      id="insignias"
      aria-labelledby="insignias-titulo"
      className="grid scroll-mt-24 gap-5 rounded-3xl border bg-card p-5"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="insignias-titulo" className="text-lg font-semibold">
          Tus insignias
        </h2>
        <span className="text-xs text-muted-foreground">
          {earned} de {badges.length}
        </span>
      </div>
      <ul className="grid grid-cols-3 gap-x-3 gap-y-5">
        {badges.map(({ badge, value, level, next }) => {
          const { Icon, colors } = BADGE_ART[badge];
          const summary = [
            level === null ? 'todavía no la ganaste' : `ganada: ${badgeLevelLabel(badge, level)}`,
            next ? `próxima: ${badgeLevelLabel(badge, next)}` : 'nivel máximo',
          ].join('. ');
          // La racha puede cortarse por debajo del nivel ganado: la barra no baja de cero.
          const from = level ?? 0;
          const progress = next ? Math.min(1, Math.max(0, (value - from) / (next - from))) : 1;
          return (
            <li
              key={badge}
              aria-label={`${BADGE_NAME[badge]}: ${summary}.`}
              className="grid content-start justify-items-center gap-1.5"
            >
              <span className="w-full max-w-32">
                <BadgeShield
                  Icon={Icon}
                  colors={colors}
                  value={level === null && badge === 'comeback' ? '—' : badgeShort(badge, level ?? next ?? 1)}
                  earned={level !== null}
                />
              </span>
              <span aria-hidden className="text-center text-xs font-semibold leading-tight sm:text-sm">
                {BADGE_NAME[badge]}
              </span>
              <span aria-hidden className="grid w-full justify-items-center gap-1">
                <span className="h-1.5 w-full max-w-20 overflow-hidden rounded-full bg-muted">
                  {/* Un mínimo visible: en 0 % la barra vacía parece rota. */}
                  <span
                    className="block h-full rounded-full bg-highlight"
                    style={{ width: `${Math.max(6, progress * 100)}%` }}
                  />
                </span>
                <span className="text-center text-[11px] leading-tight text-muted-foreground">
                  {caption(badge, value, level, next)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Lo que falta, corto. Sin ganar, la pastilla ya muestra la meta: alcanza con "Faltan 5". Ganada, se dice hacia cuál.
 * ¡Volviste! no se persigue: solo se explica cuándo sale.
 */
function caption(badge: BadgeRow['badge'], value: number, level: number | null, next: number | null) {
  if (badge === 'comeback') {
    return level === null ? 'Tras un mes sin venir' : `Volviste ${level === 1 ? '1 vez' : `${level} veces`}`;
  }
  if (!next) return '¡Completa!';
  const missing = Math.max(1, next - value);
  return level === null
    ? `${missing === 1 ? 'Falta' : 'Faltan'} ${missing}`
    : `${missing} para ${badgeShort(badge, next)}`;
}
