'use client';

import { useRef } from 'react';
import {
  BODY_SHAPE_MAX,
  BODY_SHAPE_MIN,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  BODY_ZONE_LABELS,
  bodyShapeLevelLabel,
  isNeutralBodyShape,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { Button } from '../components/button';
import { Label } from '../components/label';

const KINDS = [
  { key: 'muscle', label: 'Músculo' },
  { key: 'fat', label: 'Grasa' },
] as const;

/**
 * Los ajustes de forma de "Mi progreso": por zona, más o menos músculo y grasa que lo que el modelo deduce de las medidas.
 * Los ocho deslizadores viajan en el formulario (name = shape_<zona>_<muscle|fat>, un entero de -2 a 2).
 */
export function BodyShapeFields({
  value,
  onChange,
  onFocusZone,
  idPrefix = 'shape',
}: {
  value: BodyShape;
  onChange: (next: BodyShape) => void;
  /** Para resaltar la zona en el modelo, como las medidas: la zona al enfocar o tocar un ajuste, null al salir. */
  onFocusZone?: (zone: BodyZone | null) => void;
  idPrefix?: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);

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
          Estos ajustes solo cambian cómo se ve tu figura. No cambian tus medidas ni tus números. Los de pecho y abdomen
          se notan mejor de perfil.
        </p>
      </div>

      {BODY_ZONES.map((zone) => (
        // min-w-0: un fieldset no se achica por debajo de su contenido si no se lo pide.
        <fieldset
          key={zone}
          className="grid min-w-0 gap-2 rounded-2xl border px-3 pt-2 pb-2"
          onFocus={() => onFocusZone?.(zone)}
          onBlur={() => onFocusZone?.(null)}
          onPointerDown={() => onFocusZone?.(zone)}
        >
          <legend className="px-1 text-sm font-semibold">{BODY_ZONE_LABELS[zone]}</legend>
          {KINDS.map(({ key, label }) => {
            const id = `${idPrefix}-${zone}-${key}`;
            const level = value[zone][key];
            return (
              <div key={key} className="grid min-w-0 gap-1">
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
                    name={`shape_${zone}_${key}`}
                    type="range"
                    min={BODY_SHAPE_MIN}
                    max={BODY_SHAPE_MAX}
                    step={1}
                    value={level}
                    // La forma neutra está congelada: se copia la zona en vez de asignarle.
                    onChange={(event) =>
                      onChange({ ...value, [zone]: { ...value[zone], [key]: Number(event.target.value) } })
                    }
                    // Nombre único por control ("Músculo de brazos"): en la lista de controles del lector de pantalla
                    // no se ve el grupo, y es como lo nombra el error del servidor.
                    aria-label={`${label} de ${BODY_ZONE_LABELS[zone].toLowerCase()}`}
                    aria-valuetext={bodyShapeLevelLabel(level)}
                    className="h-11 min-w-0 flex-1 cursor-pointer rounded-full accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                  />
                  <span aria-hidden className="text-xs text-muted-foreground">
                    Más
                  </span>
                </div>
              </div>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
