// Gráfico de una sola serie en el tiempo, sin librerías: barras en HTML (nítidas en cualquier ancho) o línea con área
// en SVG. Una serie por gráfico: sin leyenda, el título la nombra. Sin 'use client': el hover es CSS.
import type * as React from 'react';
import { cn } from '@gymbros/ui';

export type TrendPoint = {
  /** Etiqueta corta del eje ("nov.", "10/11"). */
  label: string;
  /** Etiqueta completa para el tooltip y la tabla ("noviembre de 2026"). */
  full: string;
  /** Solo para la altura; null = sin dato (no es cero). */
  value: number | null;
  /** El valor ya formateado (la plata la formatea quien llama, desde el texto de la base). */
  display: string;
  /** Período en curso: se pinta más claro y lo dice la tabla. */
  current?: boolean;
};

/** Tope "redondo" del eje: 1, 2, 5 o 10 por la potencia de diez que corresponda. */
export function niceMax(max: number) {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 5, 10].find((n) => n * power >= max) ?? 10;
  return step * power;
}

export function TrendChart({
  points,
  kind = 'bar',
  caption,
  // Conteos: la marca del medio puede caer en 0,5 o 2,5; medio gimnasio no existe, se deja en blanco.
  formatTick = (n) => (Number.isInteger(n) ? n.toLocaleString('es-AR') : ''),
  empty,
}: {
  points: TrendPoint[];
  kind?: 'bar' | 'area';
  /** Qué mide, para la tabla ("Gimnasios nuevos por mes"). */
  caption: string;
  formatTick?: (n: number) => string;
  /** Qué decir cuando no hay ningún dato todavía. */
  empty: React.ReactNode;
}) {
  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  // En la línea, null es "sin dato" y un 0 es un dato (gimnasio sin socios). En las barras, todo en cero es "todavía nada".
  if (kind === 'area' ? values.length === 0 : values.every((v) => v === 0)) {
    return (
      <p className="grid min-h-40 place-items-center rounded-2xl bg-muted px-4 text-center text-sm text-muted-foreground">
        {empty}
      </p>
    );
  }
  const top = niceMax(Math.max(...values));
  const pct = (v: number) => (v / top) * 100;
  const n = points.length;
  // Centro de cada columna, para que la línea pase por el mismo lugar que el hover.
  const x = (i: number) => ((i + 0.5) / n) * 100;
  // Tramos sin huecos: un null corta la línea en vez de bajarla a cero.
  const runs: { i: number; v: number }[][] = [];
  points.forEach((p, i) => {
    if (p.value === null) return void runs.push([]);
    if (!runs.length) runs.push([]);
    runs[runs.length - 1]!.push({ i, v: p.value });
  });
  const lastWithValue = points.findLastIndex((p) => p.value !== null);

  return (
    <div className="@container grid gap-3">
      <div aria-hidden className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        {/* Eje: tres marcas, recesivas. En el flujo (no absolutas) para que la columna tome el ancho de la más larga. */}
        <div className="flex h-40 flex-col justify-between text-right text-[10px] leading-none text-muted-foreground tabular-nums">
          {[1, 0.5, 0].map((f) => (
            <span
              key={f}
              // La de arriba y la de abajo se corren media línea para quedar centradas en su guía.
              className={cn('whitespace-nowrap', f === 1 && '-translate-y-1/2', f === 0 && 'translate-y-1/2')}
            >
              {/* Espacio duro: una marca en blanco igual ocupa su renglón. */}
              {formatTick(top * f) || ' '}
            </span>
          ))}
        </div>
        <div className="relative h-40">
          {[0, 50, 100].map((t) => (
            <div
              key={t}
              className={cn('absolute inset-x-0 border-t', t === 100 ? 'border-foreground/25' : 'border-dashed')}
              style={{ top: `${t}%` }}
            />
          ))}
          {kind === 'area' && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 size-full overflow-visible"
            >
              {runs
                .filter((run) => run.length)
                .map((run) => {
                  const line = run.map(({ i, v }) => `${x(i)},${100 - pct(v)}`).join(' L ');
                  const first = run[0]!;
                  const last = run[run.length - 1]!;
                  return (
                    <g key={first.i}>
                      <path d={`M ${x(first.i)},100 L ${line} L ${x(last.i)},100 Z`} className="fill-primary/10" />
                      <path
                        d={`M ${line}`}
                        fill="none"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        className="stroke-primary"
                      />
                    </g>
                  );
                })}
            </svg>
          )}
          <ol className="absolute inset-0 flex">
            {points.map((p, i) => (
              <li key={p.full} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
                {/* Guía vertical al pasar: toda la columna es el blanco del mouse, no solo la barra. */}
                <span className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-px bg-foreground/15 group-hover:block" />
                {kind === 'bar' && p.value !== null && p.value > 0 && (
                  <span
                    className={cn(
                      'relative mx-[2px] w-full max-w-7 rounded-t-[4px] transition-opacity group-hover:opacity-80',
                      p.current ? 'bg-primary/35' : 'bg-primary',
                    )}
                    style={{ height: `max(${pct(p.value)}%, 2px)` }}
                  />
                )}
                {kind === 'area' && p.value !== null && (
                  <span
                    className={cn(
                      'absolute left-1/2 size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-primary ring-2 ring-card',
                      i === lastWithValue ? 'block' : 'hidden group-hover:block',
                    )}
                    style={{ bottom: `${pct(p.value)}%` }}
                  />
                )}
                <span
                  className={cn(
                    'pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max max-w-40 rounded-xl bg-foreground px-2.5 py-1.5 text-xs text-background shadow-lg group-hover:block',
                    i < n / 2 ? 'left-0' : 'right-0',
                  )}
                >
                  <span className="block text-background/70">{p.full}</span>
                  <span className="font-bold tabular-nums">{p.value === null ? 'Sin dato' : p.display}</span>
                  {p.current && <span className="block text-background/70">En curso</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <span />
        <ol className="flex pt-1.5 text-[10px] leading-none text-muted-foreground">
          {points.map((p, i) => (
            // Si el gráfico es angosto (no la pantalla), una etiqueta sí y una no.
            <li
              key={p.full}
              className={cn(
                'min-w-0 flex-1 overflow-visible whitespace-nowrap text-center',
                // Contando desde la última, que siempre queda: así nunca se pisan las dos del final.
                (n - 1 - i) % 2 === 1 && '@max-[36rem]:invisible',
              )}
            >
              {p.label}
            </li>
          ))}
        </ol>
      </div>
      <details className="group/table text-sm">
        <summary className="w-fit cursor-pointer rounded-full text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Ver los números
        </summary>
        <table className="mt-2 w-full text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th scope="col" className="py-1.5 font-semibold">
                Período
              </th>
              <th scope="col" className="py-1.5 text-right font-semibold">
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.full} className="border-b last:border-0">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {p.full}
                  {p.current ? ' (en curso)' : ''}
                </th>
                <td className="py-1.5 text-right font-semibold tabular-nums">
                  {p.value === null ? 'Sin dato' : p.display}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
