'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  BODY_DEFAULTS,
  BODY_SHAPE_NEUTRAL,
  plausibleBody,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { fetchMannequinModel } from '@gymbros/core/body-assets';
import { BodyMeasureFields, BodyShapeFields, BodyStats, BodyViewerBoundary, Button, cn } from '@gymbros/ui';
import type { BodyView } from '@gymbros/ui/body-viewer';
import { Panel } from '@/components/admin-ui';
import { envLabel } from '@/lib/env-label';

// En el celular la figura queda fija arriba (alto --fig) mientras se mueven las medidas y los ajustes, como en la app:
// si no, al enfocar un ajuste la figura quedaba fuera de la pantalla y no se veía ni el resaltado ni el cambio. En
// escritorio la tarjeta queda fija al costado: con 50vh entra entera (figura + controles) desde 700 px de alto.
const VIEWER_BOX = 'h-[var(--fig)] w-full rounded-2xl lg:h-[50vh] lg:min-h-72';
const PLACEHOLDER = cn(VIEWER_BOX, 'grid place-items-center bg-muted p-6 text-center text-sm text-muted-foreground');

// Three.js pesa: el visor va en su propio bloque, solo en el navegador, y el resto de la Admin no lo carga.
const BodyViewer = dynamic(() => import('@gymbros/ui/body-viewer'), {
  ssr: false,
  loading: () => (
    <div role="status" className={cn(PLACEHOLDER, 'motion-safe:animate-pulse')}>
      Cargando la figura…
    </div>
  ),
});

let webgl: boolean | undefined;
function hasWebGL() {
  if (webgl === undefined) {
    try {
      const canvas = document.createElement('canvas');
      webgl = Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}
const subscribeNever = () => () => {};

type Compare = 'none' | 'ghost' | 'side';

const SEXES: { value: BodySex; label: string; spoken: string }[] = [
  { value: 'female', label: 'Femenino', spoken: 'femenina' },
  { value: 'male', label: 'Masculino', spoken: 'masculina' },
];
const VIEWS: { value: BodyView; label: string; spoken: string }[] = [
  { value: 'front', label: 'Frente', spoken: 'de frente' },
  { value: 'side', label: 'Perfil', spoken: 'de perfil' },
  { value: 'back', label: 'Espalda', spoken: 'de espaldas' },
];
const COMPARES: { value: Compare; label: string }[] = [
  { value: 'none', label: 'Solo actual' },
  { value: 'ghost', label: 'Superpuesto' },
  { value: 'side', label: 'Lado a lado' },
];

// atajo: copia del selector de apps/app (progreso/body-studio.tsx); si aparece un tercer uso, subirlo a packages/ui.
function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  describedBy?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      className="grid auto-cols-fr grid-flow-col gap-1 rounded-full bg-muted p-1"
    >
      {options.map((option) => {
        const active = value === option.value;
        return (
          <Button
            key={option.value}
            type="button"
            aria-pressed={active}
            variant={active ? 'brand' : 'ghost'}
            onClick={() => onChange(option.value)}
            // La elegida se nota por la pastilla rellena y el peso, no solo por el color.
            className={cn('rounded-full px-2', active ? 'font-semibold' : 'text-muted-foreground')}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}

/** Todo el estado es local: nada se guarda ni se envía. */
export function BodyPreview() {
  const [sex, setSex] = useState<BodySex>('female');
  const [measures, setMeasures] = useState<BodyMeasures>(BODY_DEFAULTS.female);
  const [shape, setShape] = useState<BodyShape>(BODY_SHAPE_NEUTRAL);
  const [view, setView] = useState<BodyView>('front');
  const [compare, setCompare] = useState<Compare>('none');
  const [highlight, setHighlight] = useState<keyof BodyMeasures | null>(null);
  // El ajuste de forma enfocado resalta su zona, como las medidas.
  const [shapeFocus, setShapeFocus] = useState<BodyZone | BodyExtra | null>(null);
  // En el servidor no hay lienzo: se asume que sí y se corrige al hidratar.
  const canRender = useSyncExternalStore(subscribeNever, hasWebGL, () => true);
  // El modelo de la figura elegida se pide ya, a la par del bloque de three (ver body-studio en apps/app).
  useEffect(() => {
    if (canRender) fetchMannequinModel(sex).catch(() => {});
  }, [sex, canRender]);

  const example = BODY_DEFAULTS[sex];
  // Mismo objeto mientras no cambien: el visor no tiene que rearmar la comparación con cada tecla o foco.
  const comparing = useMemo(
    () => (compare === 'none' ? null : { measures: example, mode: compare }),
    [example, compare],
  );
  const spokenSex = SEXES.find((option) => option.value === sex)?.spoken ?? '';
  const spokenView = VIEWS.find((option) => option.value === view)?.spoken ?? '';
  // Como en la app: el visor recibe lo cargado; acá solo hace falta saber si hay avisos.
  // 'proportions' avisa de la altura sin ajustar nada.
  const adjusted = plausibleBody(sex, measures).notices.some((n) => n.kind !== 'proportions');

  const noViewer = (
    <p className={PLACEHOLDER}>
      No pudimos mostrar la figura 3D en este navegador. Las medidas y los números funcionan igual.
    </p>
  );

  return (
    // En el celular es una columna flex y la tarjeta "Figura" se disuelve en ella (contents): la figura fija solo se
    // queda arriba mientras pasa su contenedor, y adentro de la tarjeta se iba con ella.
    <div className="flex flex-col gap-6 [--fig:max(29svh,11rem)] lg:grid lg:grid-cols-2 lg:items-start">
      <Panel title="Figura" className="max-lg:contents lg:sticky lg:top-8">
        <Segmented
          label="Tipo de figura"
          options={SEXES}
          value={sex}
          onChange={(next) => {
            setSex(next);
            // Como en la app: cada figura arranca con sus propias medidas de ejemplo y sin ajustes de forma.
            setMeasures(BODY_DEFAULTS[next]);
            setShape(BODY_SHAPE_NEUTRAL);
          }}
        />
        {/* Debajo de la barra de arriba (y de la franja de ambiente, si está); el fondo tapa lo que pasa por detrás. */}
        <div
          className={cn(
            'sticky z-10 -mx-4 bg-background px-4 py-2 lg:static lg:mx-0 lg:bg-transparent lg:p-0 [@media(max-height:480px)]:static',
            envLabel()
              ? 'top-[calc(5.25rem+1px+env(safe-area-inset-top))]'
              : 'top-[calc(3.5rem+1px+env(safe-area-inset-top))]',
          )}
        >
          {/* El límite de error cubre el bloque que no baja y el visor que lanza: el resto de la página sigue andando. */}
          {canRender ? (
            <BodyViewerBoundary fallback={noViewer}>
              <BodyViewer
                sex={sex}
                measures={measures}
                // El inicial (los valores de ejemplo) va sin ajustes: la comparación muestra qué cambia la forma.
                shape={shape}
                compare={comparing}
                view={view}
                highlight={shapeFocus ?? highlight}
                label={`Figura 3D ${spokenSex} con medidas de ejemplo, vista ${spokenView}${
                  comparing ? ', comparada con los valores de ejemplo' : ''
                }. Los números están en la tarjeta Números.${
                  adjusted ? ' Algunas medidas se dibujan ajustadas: los avisos están debajo de cada medida.' : ''
                }`}
                className={VIEWER_BOX}
              />
            </BodyViewerBoundary>
          ) : (
            noViewer
          )}
        </div>
        <Segmented label="Vista de la figura" options={VIEWS} value={view} onChange={setView} />
        <Segmented
          label="Comparar con los valores de ejemplo"
          options={COMPARES}
          value={compare}
          onChange={setCompare}
          describedBy="comparar-ayuda"
        />
        <p id="comparar-ayuda" className="text-xs text-muted-foreground">
          Compara lo que estás viendo con los valores de ejemplo de la figura elegida. Mové una medida para notar la
          diferencia.
        </p>
      </Panel>

      <div className="grid min-w-0 gap-6 max-lg:[&_input]:scroll-mt-[calc(var(--fig)+10rem)]">
        <Panel title="Números">
          <BodyStats sex={sex} measures={measures} />
        </Panel>
        <Panel
          title="Medidas"
          description="Movés un control y la figura y los números cambian al toque. Acá no se guarda nada. Si una medida no cierra con las demás, la figura usa el valor posible más cercano y te avisa debajo del control."
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setMeasures(example);
                setShape(BODY_SHAPE_NEUTRAL);
              }}
            >
              Volver a los valores de ejemplo
            </Button>
          }
        >
          <BodyMeasureFields sex={sex} value={measures} onChange={setMeasures} onFocusField={setHighlight} />
          <div className="border-t pt-4">
            {/* El busto aparece con la figura femenina. */}
            <BodyShapeFields sex={sex} value={shape} onChange={setShape} onFocusZone={setShapeFocus} />
          </div>
        </Panel>
      </div>
    </div>
  );
}
