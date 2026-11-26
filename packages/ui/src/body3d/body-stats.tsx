import {
  BMI_CATEGORY_LABEL,
  BODY_ESTIMATE_NOTICE,
  estimateBodyComposition,
  type BmiCategory,
  type BodyMeasures,
  type BodySex,
} from '@gymbros/core';
import type * as React from 'react';
import { cn } from '../lib/utils';

const one = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// atajo: trazos de lucide copiados a mano, porque packages/ui no depende de lucide-react (la Admin no lo instala);
// cambiarlos por el paquete si algún día se suma a packages/ui.
const CIRCLE = 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0';
const ICONS = {
  activity: [
    'M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2',
  ],
  droplet: ['M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z'],
  dumbbell: [
    'M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z',
    'm2.5 21.5 1.4-1.4',
    'm20.1 3.9 1.4-1.4',
    'M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z',
    'm9.6 14.4 4.8-4.8',
  ],
  person: ['M13 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0', 'm9 20 3-6 3 6', 'm6 8 6 2 6-2', 'M12 10v4'],
  check: [CIRCLE, 'm9 12 2 2 4-4'],
  warning: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  alert: [CIRCLE, 'M12 8v4', 'M12 16h.01'],
} as const;

export function Icon({ name, className }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-4 shrink-0', className)}
    >
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

// Nunca solo color: cada categoría lleva ícono + texto (AGENTS.md §3).
const CATEGORY: Record<BmiCategory, { icon: keyof typeof ICONS; className: string }> = {
  underweight: { icon: 'warning', className: 'text-warning' },
  normal: { icon: 'check', className: 'text-success' },
  overweight: { icon: 'warning', className: 'text-warning' },
  obesity: { icon: 'alert', className: 'text-destructive' },
};

function Tile({
  icon,
  label,
  value,
  unit,
  children,
}: {
  icon: keyof typeof ICONS;
  label: string;
  value: string;
  unit?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1 rounded-2xl border bg-card p-3 text-card-foreground">
      <dt className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
          <Icon name={icon} />
        </span>
        {label}
      </dt>
      <dd className="text-2xl font-bold leading-tight tabular-nums">
        {value}
        {unit && <span className="text-base font-semibold"> {unit}</span>}
      </dd>
      <dd className="text-xs text-muted-foreground">{children}</dd>
    </div>
  );
}

/** IMC, grasa, músculo y masa magra estimados con la cinta métrica. Sirve en vivo: recalcula con cada cambio. */
export function BodyStats({
  sex,
  measures,
  example = false,
}: {
  sex: BodySex;
  measures: BodyMeasures;
  /** Las medidas todavía son las de ejemplo: no se le pone una categoría ("Sobrepeso") a un número que no es de la persona. */
  example?: boolean;
}) {
  const { bmi, category, fatPct, fatKg, leanKg, musclePct, muscleKg } = estimateBodyComposition(sex, measures);
  const status = CATEGORY[category];

  return (
    <div className="grid gap-2">
      <dl className="grid grid-cols-2 gap-3">
        <Tile icon="activity" label="IMC" value={one.format(bmi)}>
          {example ? (
            'Valor de ejemplo'
          ) : (
            <span className={cn('inline-flex items-center gap-1 text-sm font-semibold', status.className)}>
              <Icon name={status.icon} />
              {BMI_CATEGORY_LABEL[category]}
            </span>
          )}
        </Tile>
        <Tile icon="droplet" label="Grasa estimada" value={one.format(fatPct)} unit="%">
          {one.format(fatKg)} kg
        </Tile>
        <Tile icon="dumbbell" label="Músculo estimado" value={one.format(muscleKg)} unit="kg">
          {one.format(musclePct)} % del peso
        </Tile>
        <Tile icon="person" label="Masa magra estimada" value={one.format(leanKg)} unit="kg">
          Tu peso sin la grasa
        </Tile>
      </dl>
      <BodyEstimateNotice />
    </div>
  );
}

/**
 * El aviso que va junto a IMC, grasa y músculo en cada vista que los muestra (regla del dueño del 14/11/2026).
 * Siempre visible y legible (no letra chica gris): nadie tiene que tomar estos números por un estudio clínico.
 */
export function BodyEstimateNotice({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p {...props} className={cn('flex items-start gap-2 rounded-2xl bg-muted p-3 text-sm', className)}>
      <Icon name="warning" className="mt-0.5" />
      {BODY_ESTIMATE_NOTICE}
    </p>
  );
}
