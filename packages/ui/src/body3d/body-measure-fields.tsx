'use client';

import { useMemo, useState } from 'react';
import {
  BODY_LABELS,
  BODY_LIMITS,
  BODY_WITH_ARTICLE,
  bodyNoticeText,
  plausibleBody,
  type BodyMeasures,
  type BodySex,
} from '@gymbros/core';
import { Input } from '../components/input';
import { Label } from '../components/label';
import { Icon } from './body-stats';

type Key = keyof BodyMeasures;

const KEYS = Object.keys(BODY_LABELS) as Key[];
const list = new Intl.ListFormat('es-AR', { type: 'conjunction' });
const toText = (value: number) => String(value).replace('.', ',');
// Acepta la coma decimal; vacío o texto que no es número da NaN.
export const parseMeasure = (text: string) => (text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.')));
export const roundMeasure = (value: number) => Math.round(value * 10) / 10;

/**
 * Las siete medidas de "Mi progreso": por cada una, un deslizador y un campo numérico sincronizados.
 * El campo numérico es el que viaja en el formulario (name = la clave de la medida).
 * Una medida que no cierra con las demás lleva su aviso debajo, sin bloquear el guardado.
 */
export function BodyMeasureFields({
  sex,
  value,
  onChange,
  onFocusField,
  idPrefix = 'body',
}: {
  sex: BodySex;
  value: BodyMeasures;
  onChange: (next: BodyMeasures) => void;
  /** Para resaltar la zona en el modelo: la clave al enfocar o tocar un campo, null al salir. */
  onFocusField?: (key: Key | null) => void;
  idPrefix?: string;
}) {
  // Mientras se escribe, el campo muestra lo tipeado tal cual ("7" camino a "78"): recién al salir se acota.
  const [typing, setTyping] = useState<{ key: Key; text: string } | null>(null);
  // Dato de salud: se calcula acá, en el navegador, y no se loguea.
  const { notices } = useMemo(() => plausibleBody(sex, value), [sex, value]);
  const noticed = KEYS.filter((key) => notices.some((n) => n.key === key));
  // Sin números y en el orden de los controles: el texto cambia (y se anuncia) solo cuando cambia qué medidas avisan.
  const spoken =
    noticed.length === 0
      ? ''
      : `Hay ${noticed.length === 1 ? 'un aviso' : 'avisos'} en ${list.format(noticed.map((key) => BODY_WITH_ARTICLE[key]))}.`;

  return (
    <div className="grid gap-5">
      {KEYS.map((key) => {
        const { label, unit, help } = BODY_LABELS[key];
        const { min, max, step } = BODY_LIMITS[key];
        const id = `${idPrefix}-${key}`;
        const set = (next: number) => onChange({ ...value, [key]: roundMeasure(next) });
        const own = notices.filter((n) => n.key === key);
        const warn = own.length > 0 ? `${id}-aviso` : undefined;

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
                aria-describedby={warn}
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
                  const typed = parseMeasure(text);
                  // El modelo sigue al número apenas es válido; un valor a medio escribir no lo mueve.
                  if (typed >= min && typed <= max) set(typed);
                }}
                onBlur={() => {
                  if (typing?.key !== key) return;
                  const typed = parseMeasure(typing.text);
                  // Sin número vuelve al último valor bueno; fuera de rango queda en el borde.
                  if (Number.isFinite(typed)) set(Math.min(max, Math.max(min, typed)));
                  setTyping(null);
                }}
                aria-describedby={`${id}-unit ${id}-help${warn ? ` ${warn}` : ''}`}
                className="w-20 shrink-0 text-right tabular-nums"
              />
              <span id={`${id}-unit`} className="w-6 shrink-0 text-sm text-muted-foreground">
                {unit}
              </span>
            </div>
            <p id={`${id}-help`} className="text-xs text-muted-foreground">
              {help}
            </p>
            {/* Nunca solo color: ícono + texto. */}
            {warn && (
              <p id={warn} className="flex items-start gap-1 text-xs font-medium text-warning">
                <Icon name="warning" className="mt-px size-3.5" />
                <span>{own.map(bodyNoticeText).join(' ')}</span>
              </p>
            )}
          </div>
        );
      })}
      <p aria-live="polite" className="sr-only">
        {spoken}
      </p>
    </div>
  );
}
