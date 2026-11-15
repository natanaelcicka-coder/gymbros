'use client';

import { useState } from 'react';
import { BODY_LABELS, BODY_LIMITS, type BodyMeasures } from '@gymbros/core';
import { Input } from '../components/input';
import { Label } from '../components/label';

type Key = keyof BodyMeasures;

const KEYS = Object.keys(BODY_LABELS) as Key[];
const toText = (value: number) => String(value).replace('.', ',');
// Acepta la coma decimal; vacío o texto que no es número da NaN.
const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.')));
const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Las siete medidas de "Mi progreso": por cada una, un deslizador y un campo numérico sincronizados.
 * El campo numérico es el que viaja en el formulario (name = la clave de la medida).
 */
export function BodyMeasureFields({
  value,
  onChange,
  onFocusField,
  idPrefix = 'body',
}: {
  value: BodyMeasures;
  onChange: (next: BodyMeasures) => void;
  /** Para resaltar la zona en el modelo: la clave al enfocar o tocar un campo, null al salir. */
  onFocusField?: (key: Key | null) => void;
  idPrefix?: string;
}) {
  // Mientras se escribe, el campo muestra lo tipeado tal cual ("7" camino a "78"): recién al salir se acota.
  const [typing, setTyping] = useState<{ key: Key; text: string } | null>(null);

  return (
    <div className="grid gap-5">
      {KEYS.map((key) => {
        const { label, unit, help } = BODY_LABELS[key];
        const { min, max, step } = BODY_LIMITS[key];
        const id = `${idPrefix}-${key}`;
        const set = (next: number) => onChange({ ...value, [key]: round1(next) });

        return (
          <div
            key={key}
            className="grid gap-1.5"
            onFocus={() => onFocusField?.(key)}
            onBlur={() => onFocusField?.(null)}
            onPointerDown={() => onFocusField?.(key)}
          >
            <Label id={`${id}-label`} htmlFor={id}>
              {label}
            </Label>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={value[key]}
                onChange={(event) => {
                  setTyping(null);
                  set(Number(event.target.value));
                }}
                aria-labelledby={`${id}-label`}
                aria-valuetext={`${toText(value[key])} ${unit}`}
                className="h-11 min-w-0 flex-1 cursor-pointer rounded-full accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              />
              <Input
                id={id}
                name={key}
                inputMode="decimal"
                autoComplete="off"
                value={typing?.key === key ? typing.text : toText(value[key])}
                onChange={(event) => {
                  const text = event.target.value;
                  setTyping({ key, text });
                  const typed = toNumber(text);
                  // El modelo sigue al número apenas es válido; un valor a medio escribir no lo mueve.
                  if (typed >= min && typed <= max) set(typed);
                }}
                onBlur={() => {
                  if (typing?.key !== key) return;
                  const typed = toNumber(typing.text);
                  // Sin número vuelve al último valor bueno; fuera de rango queda en el borde.
                  if (Number.isFinite(typed)) set(Math.min(max, Math.max(min, typed)));
                  setTyping(null);
                }}
                aria-describedby={`${id}-unit ${id}-help`}
                className="w-20 shrink-0 text-right tabular-nums"
              />
              <span id={`${id}-unit`} className="w-6 shrink-0 text-sm text-muted-foreground">
                {unit}
              </span>
            </div>
            <p id={`${id}-help`} className="text-xs text-muted-foreground">
              {help}
            </p>
          </div>
        );
      })}
    </div>
  );
}
