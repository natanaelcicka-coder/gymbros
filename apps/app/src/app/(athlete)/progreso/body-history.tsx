'use client';

import { useActionState, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Minus, Trash2 } from 'lucide-react';
import { estimateBodyComposition, formatDate, type BodySex } from '@gymbros/core';
import { BodyEstimateNotice, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { deleteBodyMeasurementAction, type BodyState } from '@/server/actions/body';
import type { BodyEntry, MyBody } from '@/server/body';
import { initial, useTwoStep } from './body-forms';
import { CHART, chartPoints, labelledPoints } from './chart';

type Row = BodyEntry & { estimate: ReturnType<typeof estimateBodyComposition> };

// Lo que se puede mirar en el gráfico; en este mismo orden son las columnas de la tabla.
const METRICS: { key: string; label: string; unit: string; get: (row: Row) => number }[] = [
  { key: 'weight', label: 'Peso', unit: 'kg', get: (row) => row.measures.weight },
  { key: 'bmi', label: 'IMC', unit: '', get: (row) => row.estimate.bmi },
  { key: 'waist', label: 'Panza', unit: 'cm', get: (row) => row.measures.waist },
  { key: 'arm', label: 'Brazo', unit: 'cm', get: (row) => row.measures.arm },
  { key: 'chest', label: 'Pecho', unit: 'cm', get: (row) => row.measures.chest },
  { key: 'fat', label: 'Grasa', unit: '%', get: (row) => row.estimate.fatPct },
  { key: 'muscle', label: 'Músculo', unit: 'kg', get: (row) => row.estimate.muscleKg },
];

// La fecha queda fija a la izquierda mientras la tabla se desliza de costado en el celular.
const STICKY = 'sticky left-0 bg-card';

const one = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
});

/** Diferencia contra la medición anterior: ícono + signo, sin color (subir de peso no es bueno ni malo de por sí). */
function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return null;
  const diff = Math.round((now - before) * 10) / 10;
  const Icon = diff > 0 ? ArrowUp : diff < 0 ? ArrowDown : Minus;
  return (
    <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
      <Icon aria-hidden className="size-3 shrink-0" />
      {diff === 0 ? 'igual' : signed.format(diff)}
    </span>
  );
}

function DeleteEntry({ id, date, onDeleted }: { id: string; date: string; onDeleted: (date: string) => void }) {
  const [state, action, pending] = useActionState(async (prev: BodyState, formData: FormData) => {
    const next = await deleteBodyMeasurementAction(prev, formData);
    // La fila se va con este botón adentro: el aviso y el foco los maneja el historial, que sigue en pantalla.
    if (next.ok) onDeleted(date);
    return next;
  }, initial);
  const { confirming, setConfirming, confirmRef, triggerRef } = useTwoStep();

  if (!confirming) {
    return (
      <Button
        ref={triggerRef}
        type="button"
        size="sm"
        variant="outline"
        aria-label={`Borrar la medición del ${date}`}
        onClick={() => setConfirming(true)}
      >
        <Trash2 aria-hidden />
        Borrar
      </Button>
    );
  }
  return (
    <form action={action} aria-labelledby={`borrar-${id}`} className="grid gap-1">
      <input type="hidden" name="id" value={id} />
      <div className="flex items-center gap-2">
        <span id={`borrar-${id}`} className="text-xs">
          ¿Borrar la del {date}?
        </span>
        <Button
          ref={confirmRef}
          type="submit"
          size="sm"
          variant="destructive"
          disabled={pending}
          aria-describedby={`borrar-${id}`}
        >
          {pending ? 'Borrando…' : 'Sí, borrar'}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
          Cancelar
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}

function LineChart({ rows, metric }: { rows: Row[]; metric: (typeof METRICS)[number] }) {
  const series = rows.map((row) => ({ date: row.measuredOn, value: metric.get(row) }));
  const points = chartPoints(series);
  const labelled = labelledPoints(points);
  const [first, last] = [series[0], series.at(-1)];
  if (!first || !last) return null;
  const unit = metric.unit ? ` ${metric.unit}` : '';
  const bottom = CHART.height - CHART.bottom;

  return (
    <svg
      role="img"
      aria-labelledby="grafico-titulo grafico-detalle"
      viewBox={`0 0 ${CHART.width} ${CHART.height}`}
      className="w-full rounded-2xl bg-muted"
    >
      {/* Un solo texto por etiqueta: con varios pedazos, React no puede hidratar <title>. */}
      <title id="grafico-titulo">{`Evolución de ${metric.label.toLowerCase()}`}</title>
      <desc id="grafico-detalle">
        {series.length === 1
          ? `Una sola medición, del ${formatDate(first.date)}: ${one.format(first.value)}${unit}. El detalle está en la tabla.`
          : `${series.length} mediciones. Del ${formatDate(first.date)} al ${formatDate(last.date)} pasó de ${one.format(first.value)} a ${one.format(last.value)}${unit}. El detalle está en la tabla.`}
      </desc>
      <line x1={CHART.left} x2={CHART.width - CHART.right} y1={bottom + 8} y2={bottom + 8} className="stroke-input" />
      {points.length > 1 && (
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="stroke-primary"
        />
      )}
      {points.map((point, index) => (
        <g key={series[index]?.date}>
          <circle cx={point.x} cy={point.y} r={points.length > 12 ? 2.5 : 3.5} className="fill-primary" />
          {labelled.has(index) && (
            <text
              x={point.x}
              y={point.y - 9}
              textAnchor="middle"
              // Borde del color del fondo: el número se lee aunque la línea pase por detrás.
              paintOrder="stroke"
              strokeWidth={3}
              strokeLinejoin="round"
              className="fill-foreground stroke-muted text-[10px] font-semibold tabular-nums"
            >
              {one.format(series[index]?.value ?? 0)}
            </text>
          )}
        </g>
      ))}
      {/* Fechas de los extremos; con una sola medición, su fecha al medio. */}
      {series.length === 1 ? (
        <text
          x={CHART.width / 2}
          y={CHART.height - 6}
          textAnchor="middle"
          className="fill-muted-foreground text-[10px]"
        >
          {formatDate(first.date)}
        </text>
      ) : (
        <>
          <text x={CHART.left - 8} y={CHART.height - 6} className="fill-muted-foreground text-[10px]">
            {formatDate(first.date)}
          </text>
          <text
            x={CHART.width - CHART.right + 8}
            y={CHART.height - 6}
            textAnchor="end"
            className="fill-muted-foreground text-[10px]"
          >
            {formatDate(last.date)}
          </text>
        </>
      )}
    </svg>
  );
}

// Cuántos registros ilegibles se listan para borrar de a uno.
const BROKEN_SHOWN = 5;

/** Historial: gráfico de lo que se elija y tabla con todas las mediciones. `entries` llega de más vieja a más nueva. */
export function BodyHistory({
  sex,
  entries,
  broken,
}: {
  sex: BodySex;
  entries: BodyEntry[];
  /** Registros que no se pudieron leer: se listan con su fecha para poder borrarlos. */
  broken: MyBody['broken'];
}) {
  const [metricKey, setMetricKey] = useState('weight');
  const [deleted, setDeleted] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Al borrar, el botón que tenía el foco desaparece: el foco va al título y se avisa qué pasó.
  const onDeleted = (date: string) => {
    setDeleted(date);
    titleRef.current?.focus();
  };
  const metric = METRICS.find((option) => option.key === metricKey) ?? METRICS[0];
  const rows: Row[] = entries.map((entry) => ({ ...entry, estimate: estimateBodyComposition(sex, entry.measures) }));

  return (
    <section
      aria-labelledby="historial-titulo"
      className="grid gap-4 rounded-3xl border bg-card p-5 text-card-foreground"
    >
      <h2
        id="historial-titulo"
        ref={titleRef}
        tabIndex={-1}
        className="w-fit rounded-md text-lg font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Historial
      </h2>
      {/* Siempre en la página, vacío hasta que se borra algo: así el lector de pantalla lo anuncia. */}
      <p role="status" className={deleted ? 'text-sm text-success' : 'sr-only'}>
        {deleted && `Borramos la medición del ${deleted}.`}
      </p>

      {broken.length > 0 && (
        <div className="grid gap-2 rounded-2xl border p-3 text-sm">
          <p className="flex items-start gap-2 font-medium text-warning">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            No pudimos leer {broken.length} {broken.length === 1 ? 'registro' : 'registros'}.
          </p>
          <p className="text-muted-foreground">
            Tus otras mediciones no cambian. Podés borrarlos, o volver a cargar la medición de ese día: la nueva los
            reemplaza.
          </p>
          <ul className="grid gap-2">
            {broken.slice(0, BROKEN_SHOWN).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold tabular-nums">{formatDate(row.measuredOn)}</span>
                <DeleteEntry id={row.id} date={formatDate(row.measuredOn)} onDeleted={onDeleted} />
              </li>
            ))}
          </ul>
          {broken.length > BROKEN_SHOWN && (
            <p className="text-xs text-muted-foreground">
              Se muestran {BROKEN_SHOWN}: al borrarlos aparecen los que siguen.
            </p>
          )}
        </div>
      )}

      {rows.length === 0 || !metric ? (
        // Con registros ilegibles no es cierto que "no guardaste ninguna": ya lo explica el aviso de arriba.
        broken.length === 0 && <p className="text-sm text-muted-foreground">Todavía no guardaste ninguna medición.</p>
      ) : (
        <>
          {/* Arriba y no al final: debajo de una tabla larga quedaba lejos del IMC, la grasa y el músculo que acompaña. */}
          <BodyEstimateNotice />
          {/* El gráfico no se estira a todo el ancho del escritorio: la tabla, que es ancha, va abajo. */}
          <div className="grid gap-3 lg:max-w-xl">
            <div role="group" aria-label="Qué mirar en el gráfico" className="flex flex-wrap gap-2">
              {METRICS.map((option) => {
                const active = option.key === metric.key;
                return (
                  <Button
                    key={option.key}
                    type="button"
                    size="sm"
                    aria-pressed={active}
                    variant={active ? 'brand' : 'outline'}
                    onClick={() => setMetricKey(option.key)}
                    // La elegida se nota por la pastilla rellena y el peso, no solo por el color.
                    className={active ? 'rounded-full px-4 font-semibold' : 'rounded-full px-4'}
                  >
                    {option.label}
                  </Button>
                );
              })}
            </div>
            <LineChart rows={rows} metric={metric} />
          </div>

          <Table aria-labelledby="historial-titulo" aria-describedby="historial-ayuda">
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className={STICKY}>
                  Fecha
                </TableHead>
                {METRICS.map((option) => (
                  <TableHead key={option.key} scope="col">
                    {option.label}
                    {option.unit && ` (${option.unit})`}
                  </TableHead>
                ))}
                <TableHead scope="col">Nota</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows
                .map((row, index) => ({ row, previous: rows[index - 1] }))
                .reverse()
                .map(({ row, previous }) => (
                  <TableRow key={row.id}>
                    <TableHead
                      scope="row"
                      className={`h-auto p-2 align-top font-semibold text-foreground tabular-nums ${STICKY}`}
                    >
                      {formatDate(row.measuredOn)}
                    </TableHead>
                    {METRICS.map((option) => (
                      <TableCell key={option.key} className="align-top tabular-nums">
                        {one.format(option.get(row))}
                        <Delta now={option.get(row)} before={previous && option.get(previous)} />
                      </TableCell>
                    ))}
                    {/* Angosta en escritorio: con 256 a 384 px la tabla no entraba en 1280 y "Borrar" quedaba cortado.
                        En el celular la tabla se desliza igual, y ancha deja la fila más baja. */}
                    <TableCell className="min-w-64 max-w-sm whitespace-pre-line break-words align-top lg:min-w-40 lg:max-w-60">
                      {row.note ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="align-top">
                      <DeleteEntry id={row.id} date={formatDate(row.measuredOn)} onDeleted={onDeleted} />
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
          {/* Fuera de la tabla: adentro se iría de costado con las columnas. */}
          <p id="historial-ayuda" className="text-xs text-muted-foreground">
            Debajo de cada número, la diferencia con la medición anterior.
            {/* Hasta lg la pantalla es una columna angosta (max-w-md) y la tabla no entra. */}
            <span className="lg:hidden"> Deslizá la tabla hacia el costado para ver todas las columnas.</span>
          </p>
        </>
      )}
    </section>
  );
}
