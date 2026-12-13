'use client';

import dynamic from 'next/dynamic';
import { useActionState, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Eye, Info } from 'lucide-react';
import {
  BODY_DEFAULTS,
  BODY_LABELS,
  BODY_SHAPE_NEUTRAL,
  bodyOldestDate,
  estimateBodyComposition,
  formatDate,
  plausibleBody,
  sameBodyShape,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { fetchMannequinModel } from '@gymbros/core/body-assets';
import {
  BodyEstimateNotice,
  BodyMeasureFields,
  BodyShapeFields,
  BodyStats,
  BodyViewerBoundary,
  Button,
  Input,
  Label,
  cn,
} from '@gymbros/ui';
import type { BodyView } from '@gymbros/ui/body-viewer';
import { saveBodyMeasurementAction, type BodyState } from '@/server/actions/body';
import type { BodyEntry } from '@/server/body';
import { Feedback, initial } from './body-forms';
import { followNote, noteForDate, noteOn } from './body-note';

// --fig es el alto de la figura en el celular, donde queda fija arriba mientras se cargan las medidas.
// En escritorio ocupa lo que deja libre la columna fija (barra de arriba + controles), para que entre entera.
const VIEWER_BOX = 'h-[var(--fig)] w-full rounded-3xl lg:h-[calc(100vh-24rem)] lg:min-h-72';
const PLACEHOLDER = cn(VIEWER_BOX, 'grid place-items-center bg-muted p-6 text-center text-sm text-muted-foreground');

// Three.js pesa: el visor va en su propio bloque, solo en el navegador, y el resto de la app no lo carga.
const BodyViewer = dynamic(() => import('@gymbros/ui/body-viewer'), {
  ssr: false,
  loading: () => (
    <div role="status" className={cn(PLACEHOLDER, 'motion-safe:animate-pulse')}>
      Cargando tu figura…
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

type Key = keyof BodyMeasures;
type Compare = 'none' | 'ghost' | 'side';

const KEYS = Object.keys(BODY_LABELS) as Key[];
const one = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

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
const ZONES: Record<Key, string> = {
  height: 'Estatura general',
  weight: 'Todo el cuerpo: no tiene una zona propia',
  neck: 'Grosor del cuello',
  chest: 'Ancho y profundidad del tórax',
  arm: 'Grosor de los brazos',
  waist: 'Abdomen y cintura',
  back: 'Ancho de hombros',
};

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  describedBy,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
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
            disabled={disabled}
            onClick={() => onChange(option.value)}
            // Al habilitar la comparación después de guardar, la opacidad tiene que volver de inmediato.
            className={cn('rounded-full px-2 transition-colors', active ? 'font-semibold' : 'text-muted-foreground')}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * El modelo, los números y el formulario comparten un borrador de medidas y de forma: mover un deslizador
 * cambia la figura y las estimaciones en el momento, sin guardar nada.
 */
export function BodyStudio({
  sex,
  entries,
  today,
  underBar,
}: {
  sex: BodySex;
  entries: BodyEntry[];
  today: string;
  /** Hay barra del gimnasio fija arriba: en el celular la figura se pega debajo de ella y no del borde. */
  underBar: boolean;
}) {
  const [draft, setDraft] = useState<BodyMeasures>(() => entries.at(-1)?.measures ?? BODY_DEFAULTS[sex]);
  // Los ajustes de forma arrancan como en la última medición: no hay que volver a moverlos en cada carga.
  const [shape, setShape] = useState<BodyShape>(() => entries.at(-1)?.shape ?? BODY_SHAPE_NEUTRAL);
  const [view, setView] = useState<BodyView>('front');
  const [compare, setCompare] = useState<Compare>('none');
  const [highlight, setHighlight] = useState<Key | null>(null);
  // El ajuste de forma enfocado resalta su zona, como las medidas (y gana mientras se lo mueve).
  const [shapeFocus, setShapeFocus] = useState<BodyZone | BodyExtra | null>(null);
  const [measuredOn, setMeasuredOn] = useState(today);
  // Arranca con la nota de la medición de ese día: vacía, volver a guardar el mismo día la borraba sin avisar.
  const [note, setNote] = useState(() => noteOn(entries, today));
  // La nota guardada que se vio por última vez para la fecha elegida: si cambia sin remontar (se borró o se
  // reemplazó la medición), el campo la sigue; si no, una nota borrada se volvía a guardar.
  const stored = noteOn(entries, measuredOn);
  const [seenNote, setSeenNote] = useState(stored);
  if (stored !== seenNote) {
    setSeenNote(stored);
    setNote(followNote(note, seenNote, stored));
  }
  // El borrador tal como se guardó por última vez: "Medición guardada." se va apenas se mueve una medida o un ajuste.
  const [saved, setSaved] = useState<{ draft: BodyMeasures; shape: BodyShape } | null>(null);
  const [state, action, pending] = useActionState(async (prev: BodyState, formData: FormData) => {
    const next = await saveBodyMeasurementAction(prev, formData);
    if (next.ok) {
      // Recién con el guardado hecho: si falla, la nota escrita queda. La fecha vuelve a hoy para que la carga
      // siguiente no pise, sin querer, la medición vieja que se acaba de cargar; y la nota, a la de hoy (si se
      // guardó hoy, es la que ya está en el campo).
      if (measuredOn !== today) setNote(noteOn(entries, today));
      setMeasuredOn(today);
      setSaved({ draft, shape });
    }
    return next;
  }, initial);
  // En el servidor no hay lienzo: se asume que sí y se corrige al hidratar.
  const canRender = useSyncExternalStore(subscribeNever, hasWebGL, () => true);
  // El modelo de la figura (unos 800 KB) se pide ya, a la par del bloque de three: si no, recién se pedía con el visor
  // montado, una descarga detrás de la otra. Si falla, el visor lo vuelve a pedir y avisa.
  useEffect(() => {
    if (canRender) fetchMannequinModel(sex).catch(() => {});
  }, [sex, canRender]);

  // Sin ninguna medición guardada, lo que se ve son las medidas de ejemplo de la figura elegida.
  const example = entries.length === 0;
  // El "estado inicial" es la primera medición guardada, con su forma.
  const baseline = entries[0];
  // Mismo objeto mientras no cambien: el visor no tiene que rearmar la comparación con cada tecla o foco.
  const comparing = useMemo(
    () =>
      baseline && compare !== 'none' ? { measures: baseline.measures, shape: baseline.shape, mode: compare } : null,
    [baseline, compare],
  );
  const sameDay = entries.find((entry) => entry.measuredOn === measuredOn);
  // Solo avisa si guardar cambiaría algo: recién guardada, la medición del día es igual al borrador.
  const replaces =
    sameDay !== undefined &&
    (KEYS.some((key) => sameDay.measures[key] !== draft[key]) ||
      !sameBodyShape(sameDay.shape, shape) ||
      (sameDay.note ?? '') !== note.trim());
  const spokenView = VIEWS.find((option) => option.value === view)?.spoken ?? '';
  const { bmi, fatPct } = estimateBodyComposition(sex, draft);
  // El visor recibe lo cargado y lo proyecta él mismo; acá solo hace falta saber si hay avisos.
  // 'proportions' avisa de la altura sin ajustar nada.
  const adjusted = plausibleBody(sex, draft).notices.some((n) => n.kind !== 'proportions');

  const noViewer = (
    <p className={PLACEHOLDER}>
      No pudimos mostrar la figura 3D en este navegador. Tus medidas, tus números y tu historial funcionan igual.
    </p>
  );

  return (
    // En el celular es una columna flex y no una grilla: la figura fija (sticky) solo se queda arriba mientras
    // pasa todo su contenedor, y en una grilla ese contenedor sería su propia celda.
    <div className="flex flex-col gap-5 [--fig:max(29svh,11rem)] lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
      <section aria-labelledby="figura-titulo" className="contents lg:sticky lg:top-20 lg:grid lg:gap-3">
        <h2 id="figura-titulo" className="sr-only">
          Tu figura
        </h2>
        {/* En el celular la figura queda a la vista mientras se mueven los controles; el fondo tapa lo que pasa por detrás. */}
        <div
          className={cn(
            'sticky z-10 -mx-5 bg-background px-5 py-2 lg:static lg:mx-0 lg:bg-transparent lg:p-0 [@media(max-height:480px)]:static',
            underBar ? 'top-14' : 'top-0',
          )}
        >
          <div className="relative">
            {canRender ? (
              <BodyViewerBoundary fallback={noViewer}>
                <BodyViewer
                  sex={sex}
                  measures={draft}
                  shape={shape}
                  compare={comparing}
                  view={view}
                  highlight={shapeFocus ?? highlight}
                  label={`Figura 3D ${sex === 'female' ? 'femenina' : 'masculina'} armada con ${
                    example ? 'medidas de ejemplo' : 'tus medidas'
                  }, vista ${spokenView}${comparing ? ', comparada con tu estado inicial' : ''}. Los números están más abajo.${
                    adjusted ? ' Algunas medidas se dibujan ajustadas: los avisos están debajo de cada medida.' : ''
                  }`}
                  className={VIEWER_BOX}
                />
              </BodyViewerBoundary>
            ) : (
              noViewer
            )}
            {/* En el celular "Tus números" queda fuera de la pantalla al cargar: los dos principales van sobre la figura.
                Arriba a la izquierda y en tres renglones cortos: en uno solo tapaba la cabeza, y abajo, los pies. Al
                comparar no va: arriba están la leyenda del superpuesto y los rótulos "Inicial" y "Actual". */}
            <p
              aria-hidden
              hidden={comparing !== null}
              className="pointer-events-none absolute top-2 left-2 rounded-2xl bg-background/90 px-3 py-1.5 text-xs leading-tight font-semibold tabular-nums lg:hidden"
            >
              <span className="block">IMC {one.format(bmi)}</span>
              <span className="block">Grasa {one.format(fatPct)} %</span>
              <span className="block font-normal">(estimado)</span>
            </p>
          </div>
        </div>

        <div className="grid gap-3">
          {/* En el celular el IMC y la grasa van sobre la figura y "Tus números", con su aviso, queda más abajo: el
              aviso también va acá, pegado a la figura. Es el mismo texto: el lector de pantalla lo lee una vez, allá. */}
          <BodyEstimateNotice aria-hidden className="lg:hidden" />
          <Segmented label="Vista de la figura" options={VIEWS} value={view} onChange={setView} />
          <Segmented
            label="Comparar con tu estado inicial"
            options={COMPARES}
            value={baseline ? compare : 'none'}
            onChange={setCompare}
            disabled={!baseline}
            describedBy="comparar-ayuda"
          />
          <p id="comparar-ayuda" className="text-xs text-muted-foreground">
            {baseline
              ? `Compara lo que estás viendo con tu estado inicial, la medición del ${formatDate(entries[0]?.measuredOn ?? today)}.`
              : 'Guardá tu primera medición para poder comparar: va a quedar como tu estado inicial.'}
          </p>

          {/* Pastillas pegadas a la figura y no una lista desplegable: abierta, la lista no entraba en la pantalla junto a la figura. */}
          <div className="grid gap-2">
            <h3 id="zonas-titulo" className="text-sm font-semibold">
              Qué cambia en el modelo
            </h3>
            <div role="group" aria-labelledby="zonas-titulo" className="flex flex-wrap gap-1.5">
              {KEYS.map((key) => {
                const active = highlight === key;
                return (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    aria-pressed={active}
                    // El nombre accesible lleva la zona: el texto de abajo no se anuncia solo.
                    aria-label={`${BODY_LABELS[key].label}: ${ZONES[key]}`}
                    variant={active ? 'brand' : 'outline'}
                    onClick={() => setHighlight(active ? null : key)}
                    className={cn('rounded-full px-3', active && 'font-semibold')}
                  >
                    {BODY_LABELS[key].label}
                  </Button>
                );
              })}
            </div>
            {/* No solo color: la zona resaltada lleva ícono y texto. */}
            <p className="flex min-h-5 items-center gap-1 text-xs text-muted-foreground">
              {highlight ? (
                <>
                  <Eye aria-hidden className="size-4 shrink-0" />
                  <span>
                    <span className="font-semibold text-foreground">{BODY_LABELS[highlight].label}:</span>{' '}
                    {ZONES[highlight]}
                  </span>
                </>
              ) : (
                'Tocá una medida para resaltar su zona en la figura.'
              )}
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-5">
        <section aria-labelledby="numeros-titulo" className="grid gap-3">
          <h2 id="numeros-titulo" className="text-lg font-semibold">
            Tus números
          </h2>
          {example && (
            <p className="flex items-start gap-2 rounded-2xl bg-muted p-3 text-sm">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              Son valores de ejemplo. Cargá tus medidas y guardalas para ver los tuyos.
            </p>
          )}
          <BodyStats sex={sex} measures={draft} example={example} />
        </section>

        {/* scroll-mt: que la barra de arriba (y, en el celular, la figura fija) no tape el título al saltar desde el
            cartel del recordatorio. Lo mismo para el campo que recibe el foco con Tab, arriba y abajo (WCAG 2.4.11). */}
        <form
          id="medir"
          action={action}
          aria-labelledby="medir-titulo"
          className={cn(
            'grid scroll-mt-[calc(var(--fig)+9rem)] gap-5 rounded-3xl border bg-card p-5 text-card-foreground lg:scroll-mt-24',
            'max-lg:[&_input]:scroll-mt-[calc(var(--fig)+9rem)] max-lg:[&_textarea]:scroll-mt-[calc(var(--fig)+9rem)]',
            'max-md:[&_input]:scroll-mb-44 max-md:[&_textarea]:scroll-mb-44',
          )}
        >
          <div className="grid gap-1">
            <h2 id="medir-titulo" className="text-lg font-semibold">
              Mis medidas
            </h2>
            <p className="text-sm text-muted-foreground">
              {example && 'Arrancan con valores de ejemplo: poné los tuyos en cada medida. '}
              Movés un control y la figura cambia al toque. Queda en tu historial recién cuando guardás.
            </p>
          </div>

          <BodyMeasureFields sex={sex} value={draft} onChange={setDraft} onFocusField={setHighlight} />

          {/* Dentro del formulario: los ocho ajustes y "Más partes" viajan con "Guardar medición". */}
          <div className="border-t pt-5">
            {/* Copia: "Volver a normal" devuelve siempre la misma constante y, si se guardó con ella,
                "Medición guardada." (que compara por identidad) reaparecía sin haber guardado nada. */}
            <BodyShapeFields
              sex={sex}
              value={shape}
              onChange={(next) => setShape({ ...next })}
              onFocusZone={setShapeFocus}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="body-date">Fecha de la medición</Label>
            <Input
              id="body-date"
              name="measuredOn"
              type="date"
              value={measuredOn}
              // El mismo tope que el servidor: el navegador avisa en el campo antes de mandar nada.
              min={bodyOldestDate(today)}
              max={today}
              required
              onChange={(event) => {
                setNote(noteForDate(entries, note, measuredOn, event.target.value));
                setMeasuredOn(event.target.value);
              }}
              aria-describedby="body-date-help"
              className="w-fit"
            />
            <p id="body-date-help" className="text-xs text-muted-foreground">
              Si te mediste otro día, poné esa fecha.
            </p>
            <p aria-live="polite" className="text-xs">
              {replaces && (
                <span className="inline-flex items-start gap-1 font-medium text-warning">
                  <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                  Ya tenés una medición del {formatDate(measuredOn)}: si guardás, la reemplazás.
                </span>
              )}
            </p>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="body-note">Nota (opcional)</Label>
            {/* Controlada: React vacía los campos no controlados al terminar la acción, también cuando falla. */}
            <textarea
              id="body-note"
              name="note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={280}
              rows={2}
              aria-describedby="body-note-help"
              className={cn(
                'w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs md:text-sm',
                'outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring',
              )}
            />
            <p id="body-note-help" className="text-xs text-muted-foreground">
              Por ejemplo, “en ayunas” o “después de entrenar”. Hasta 280 caracteres.
            </p>
          </div>

          {/* En el celular, el botón queda a mano arriba de la barra de pestañas (08 §4.4), y el resultado va con él:
              al final del formulario quedaba fuera de la pantalla. */}
          <div className="sticky bottom-[var(--tab-bar-h)] z-20 -mx-5 grid gap-2 border-t bg-card px-5 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
            <Feedback
              state={state.ok && (draft !== saved?.draft || shape !== saved?.shape) ? initial : state}
              okText="Medición guardada."
            />
            <Button
              type="submit"
              variant="brand"
              className="h-12 w-full rounded-full text-base font-semibold max-md:h-12"
              disabled={pending}
            >
              {pending ? 'Guardando…' : 'Guardar medición'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
