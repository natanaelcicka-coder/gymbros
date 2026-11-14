import { cn } from '@gymbros/ui';
import type { WeekCount } from '@/lib/activity';

/**
 * Barras de check-ins por semana. Una sola serie: el título de la tarjeta la nombra. La semana en curso va más clara.
 * `tone` adapta el color al fondo (lima sobre la tarjeta, negro sobre el bloque lima).
 */
export function WeekBars({
  weeks,
  caption,
  tone = 'brand',
}: {
  weeks: WeekCount[];
  caption: string;
  tone?: 'brand' | 'ink';
}) {
  const max = Math.max(1, ...weeks.map((w) => w.count));
  return (
    <figure className="grid gap-2">
      <ol aria-hidden className="flex h-24 items-end gap-1.5 lg:h-40 lg:gap-3">
        {weeks.map((w) => (
          <li key={w.week} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            {w.count > 0 && <span className="text-[10px] font-bold leading-none tabular-nums">{w.count}</span>}
            <span
              className={cn(
                'w-full max-w-7 rounded-t-[4px]',
                tone === 'brand'
                  ? w.current
                    ? 'bg-brand/45'
                    : 'bg-brand'
                  : w.current
                    ? 'bg-brand-foreground/35'
                    : 'bg-brand-foreground',
                w.count === 0 && (tone === 'brand' ? 'bg-muted' : 'bg-brand-foreground/10'),
              )}
              // Sin check-ins, una rayita: se ve que la semana existe y que dio cero.
              style={{ height: w.count === 0 ? 3 : `${Math.max(8, (w.count / max) * 100)}%` }}
            />
          </li>
        ))}
      </ol>
      <ol aria-hidden className="flex gap-1.5 text-[10px] leading-none opacity-70 lg:gap-3 lg:text-xs">
        {weeks.map((w) => (
          <li key={w.week} className="min-w-0 flex-1 text-center">
            {w.current ? 'Hoy' : w.label}
          </li>
        ))}
      </ol>
      <figcaption className="sr-only">
        {caption}: {weeks.map((w) => `semana del ${w.label}${w.current ? ' (en curso)' : ''}: ${w.count}`).join('; ')}.
      </figcaption>
    </figure>
  );
}
