'use client';

import { useRef } from 'react';
import {
  BODY_EXTRA_LABELS,
  BODY_SHAPE_MAX,
  BODY_SHAPE_MIN,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  BODY_ZONE_LABELS,
  bodyExtraLevel,
  bodyExtrasFor,
  bodyShapeLevelLabel,
  isNeutralBodyShape,
  type BodyExtra,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { Button } from '../components/button';
import { Label } from '../components/label';

const KINDS = [
  { key: 'muscle', label: 'Músculo' },
  { key: 'fat', label: 'Grasa' },
] as const;

const NO_EXTRAS = { glutes: 0, hips: 0, calves: 0, bust: 0 };

/** Un deslizador de -2 a 2 con el nivel escrito al lado y las marcas "Menos" y "Más" en las puntas. */
function LevelSlider({
  id,
  name,
  label,
  spoken,
  level,
  onLevel,
}: {
  id: string;
  name: string;
  label: string;
  /** Nombre único del control para el lector de pantalla ("Músculo de brazos"): es como lo nombra el error. */
  spoken: string;
  level: number;
  onLevel: (next: number) => void;
}) {
  return (
    <div className="grid min-w-0 gap-1">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {/* Lo que se ve acá, el lector de pantalla lo escucha en el deslizador (aria-valuetext). */}
        <span aria-hidden className="text-sm font-semibold tabular-nums">
          {bodyShapeLevelLabel(level)}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span aria-hidden className="text-xs text-muted-foreground">
          Menos
        </span>
        <input
          id={id}
          name={name}
          type="range"
          min={BODY_SHAPE_MIN}
          max={BODY_SHAPE_MAX}
          step={1}
          value={level}
          onChange={(event) => onLevel(Number(event.target.value))}
          // En la lista de controles del lector de pantalla no se ve el grupo: el nombre lleva la zona o la parte.
          aria-label={spoken}
          aria-valuetext={bodyShapeLevelLabel(level)}
          className="h-11 min-w-0 flex-1 cursor-pointer rounded-full accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        />
        <span aria-hidden className="text-xs text-muted-foreground">
          Más
        </span>
      </div>
    </div>
  );
}

/**
 * Los ajustes de forma de "Mi progreso": por zona, más o menos músculo y grasa que lo que el modelo deduce de las
 * medidas (name = shape_<zona>_<muscle|fat>), y en "Más partes" un control por parte (name = shape_<parte>): en la
 * figura femenina busto primero, y glúteos, cadera y pantorrillas. Todos son enteros de -2 a 2 y viajan en el formulario.
 */
export function BodyShapeFields({
  sex,
  value,
  onChange,
  onFocusZone,
  idPrefix = 'shape',
}: {
  /** El busto se ofrece solo en la figura femenina. */
  sex: BodySex;
  value: BodyShape;
  onChange: (next: BodyShape) => void;
  /** Para resaltar la zona en el modelo, como las medidas: la zona al enfocar o tocar un ajuste, null al salir. */
  onFocusZone?: (zone: BodyZone | BodyExtra | null) => void;
  idPrefix?: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const extras = bodyExtrasFor(sex);
  // Enfocar o tocar un control resalta su zona; salir de él la apaga.
  const focusProps = (zone: BodyZone | BodyExtra) => ({
    onFocus: () => onFocusZone?.(zone),
    onBlur: () => onFocusZone?.(null),
    onPointerDown: () => onFocusZone?.(zone),
  });

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h3
            ref={title}
            tabIndex={-1}
            className="w-fit rounded-md text-base font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            Ajustá tu figura
          </h3>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isNeutralBodyShape(value)}
            onClick={() => {
              onChange(BODY_SHAPE_NEUTRAL);
              // El botón se deshabilita al usarlo: el foco va al título para que no se pierda.
              title.current?.focus();
            }}
          >
            Volver a normal
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Estos ajustes solo cambian cómo se ve tu figura. No cambian tus medidas ni tus números. Los de pecho se notan
          mejor de perfil.
        </p>
      </div>

      {BODY_ZONES.map((zone) => (
        // min-w-0: un fieldset no se achica por debajo de su contenido si no se lo pide.
        <fieldset key={zone} className="grid min-w-0 gap-2 rounded-2xl border px-3 pt-2 pb-2" {...focusProps(zone)}>
          <legend className="px-1 text-sm font-semibold">{BODY_ZONE_LABELS[zone]}</legend>
          {KINDS.map(({ key, label }) => (
            <LevelSlider
              key={key}
              id={`${idPrefix}-${zone}-${key}`}
              name={`shape_${zone}_${key}`}
              label={label}
              spoken={`${label} de ${BODY_ZONE_LABELS[zone].toLowerCase()}`}
              level={value[zone][key]}
              // La forma neutra está congelada: se copia la zona en vez de asignarle.
              onLevel={(level) => onChange({ ...value, [zone]: { ...value[zone], [key]: level } })}
            />
          ))}
        </fieldset>
      ))}

      <fieldset className="grid min-w-0 gap-2 rounded-2xl border px-3 pt-2 pb-2">
        <legend className="px-1 text-sm font-semibold">Más partes</legend>
        <p className="text-xs text-muted-foreground">
          {sex === 'female'
            ? 'Cambian el tamaño de cada parte en la figura. Tu medida de pecho y tus números no cambian. Al tocar una parte, la figura gira para que se vea.'
            : 'Cambian el tamaño de cada parte en la figura. Tus números no cambian. Al tocar una parte, la figura gira para que se vea.'}
        </p>
        {extras.map((extra) => (
          // Cada parte resalta la suya: el grupo es de varias.
          <div key={extra} {...focusProps(extra)}>
            <LevelSlider
              id={`${idPrefix}-${extra}`}
              name={`shape_${extra}`}
              label={BODY_EXTRA_LABELS[extra].label}
              spoken={BODY_EXTRA_LABELS[extra].name}
              level={bodyExtraLevel(value, extra)}
              onLevel={(level) => onChange({ ...value, extras: { ...NO_EXTRAS, ...value.extras, [extra]: level } })}
            />
          </div>
        ))}
      </fieldset>
    </div>
  );
}
