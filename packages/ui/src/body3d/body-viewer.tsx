'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  BODY_LABELS,
  BODY_LIMITS,
  BODY_SHAPE_MAX,
  BODY_SHAPE_MIN,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  BODY_ZONE_LABELS,
  bodyShapeLevelLabel,
  plausibleBody,
  simulateBody,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { Button } from '../components/button';
import { Input } from '../components/input';
import { cn } from '../lib/utils';
import { parseMeasure, roundMeasure } from './body-measure-fields';
import { createBodyScene, type BodyScene, type BodySceneProps, type BodyView } from './body-scene';

export type { BodyView };

export type BodyViewerProps = {
  sex: BodySex;
  /** Cuerpo actual: el maniquí se adapta a estas medidas. */
  measures: BodyMeasures;
  /** Ajustes de músculo y grasa por zona del cuerpo actual (por defecto, ninguno). */
  shape?: BodyShape;
  /**
   * Cuerpo "inicial" para comparar: como contorno encima del actual ('ghost') o al lado ('side'), con su propia forma
   * (sin forma = la neutra).
   */
  compare?: { measures: BodyMeasures; mode: 'ghost' | 'side'; shape?: BodyShape } | null;
  /** Vista fija; al cambiar, la cámara se acomoda. El usuario igual puede girar y hacer zoom. */
  view?: BodyView;
  /** Zona que se resalta en el modelo: la de una medida (leyenda de zonas), la de un ajuste de forma o una parte. */
  highlight?: keyof BodyMeasures | BodyZone | BodyExtra | null;
  /** Texto para lectores de pantalla: el lienzo es una imagen, los números van aparte en la página. */
  label: string;
  className?: string;
};

// loading: todavía no hay figura · paused: el navegador se llevó el contexto WebGL · offline: no se pudo bajar el
// modelo (se puede reintentar) · failed: no hay WebGL o falló.
type Status = 'loading' | 'ready' | 'paused' | 'offline' | 'failed';

const TURN = Math.PI / 12; // 15° por flecha
const TILT = Math.PI / 18;
const ZOOM = 0.85;

// Fondo de estudio hecho con los tokens del tema, más claro al centro. En claro es un gris medio (como una foto de
// estudio): el maniquí es casi blanco y sobre un gris clarito se lavaba. En oscuro, casi negro.
const STUDIO =
  '[--bv-hi:color-mix(in_oklab,var(--muted)_62%,var(--foreground))] [--bv-lo:color-mix(in_oklab,var(--muted)_45%,var(--foreground))] ' +
  'dark:[--bv-hi:color-mix(in_oklab,var(--muted)_76%,var(--foreground))] dark:[--bv-lo:var(--background)] ' +
  'bg-[radial-gradient(120%_85%_at_50%_38%,var(--bv-hi),var(--bv-lo))]';
const PILL = 'rounded-full bg-background/85 px-2.5 py-0.5 text-xs font-medium text-foreground shadow-sm';
const NOTICE = 'absolute inset-0 grid place-items-center p-6 text-center text-sm';
const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

export default function BodyViewer(props: BodyViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const { draw } = plausibleBody(props.sex, props.measures);
  const key = props.highlight;
  const measure = key && key in BODY_LABELS ? (key as keyof BodyMeasures) : null;
  return (
    <>
      <BodyViewport {...props} measures={draw}>
        <Button
          type="button"
          variant="brand"
          className="rounded-full px-2.5 text-sm max-[360px]:text-xs"
          aria-haspopup="dialog"
          onClick={() => {
            dialog.current?.showModal();
            setOpen(true);
          }}
        >
          Simular peso y grasa
        </Button>
        {measure && draw[measure] !== props.measures[measure] && (
          <span className="pointer-events-none absolute bottom-14 left-2 rounded-xl bg-background/95 px-2.5 py-1.5 text-xs tabular-nums">
            <span className="block">{BODY_LABELS[measure].label} en 3D</span>
            <strong>
              {number.format(draw[measure])} {BODY_LABELS[measure].unit}
            </strong>
          </span>
        )}
      </BodyViewport>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onClose={() => setOpen(false)}
        className="fixed inset-0 m-auto max-h-[96dvh] w-[min(64rem,96vw)] max-w-none overscroll-contain rounded-3xl border bg-card text-card-foreground shadow-xl backdrop:bg-black/65 max-sm:open:h-dvh max-sm:open:max-h-dvh max-sm:open:w-screen max-sm:open:rounded-none"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-card px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h2 id={title} className="text-base font-semibold">
            Simular peso y grasa
            <span className="block text-xs font-normal text-muted-foreground">Vista previa · No se guarda</span>
          </h2>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => dialog.current?.close()}>
            Cerrar
          </Button>
        </div>
        {/* Al cerrar se descartan la proyección y su escena. Ningún campo pertenece al formulario del socio. */}
        {open && <Simulation {...props} />}
      </dialog>
    </>
  );
}

/**
 * Visor 3D del maniquí. Se carga siempre con next/dynamic y ssr: false. Crea un solo WebGLRenderer, lo libera al
 * desmontar y dibuja a demanda (cuando cambian las props, el tamaño o la cámara), no en un bucle.
 */
function BodyViewport({
  sex,
  measures,
  shape = BODY_SHAPE_NEUTRAL,
  compare = null,
  view = 'front',
  highlight = null,
  label,
  className,
  children,
  simulation = false,
  viewRevision = 0,
}: BodyViewerProps & { children: ReactNode; simulation?: boolean; viewRevision?: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const initialTagRef = useRef<HTMLSpanElement>(null);
  const currentTagRef = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<BodyScene | null>(null);
  const propsRef = useRef<BodySceneProps>({ sex, measures, shape, compare, view, highlight });
  const [status, setStatus] = useState<Status>('loading');
  // Fracción del modelo bajada mientras carga (null: ya bajó, se está armando). Con la red lenta del gimnasio la
  // descarga tarda varios segundos y un cartel fijo parecía colgado.
  const [progress, setProgress] = useState<number | null>(null);
  // Cada reintento vuelve a montar la escena desde cero.
  const [attempt, setAttempt] = useState(0);
  const hintId = useId();

  // Las props viajan por una ref: escribir en un campo no vuelve a montar nada, la escena compara y deforma lo justo.
  useEffect(() => {
    propsRef.current = { sex, measures, shape, compare, view, highlight };
    sceneRef.current?.update(propsRef.current);
  }, [sex, measures, shape, compare, view, highlight]);

  // El giro manual cambia la cámara aunque el botón de vista siga seleccionado.
  useEffect(() => {
    if (viewRevision) sceneRef.current?.resetView();
  }, [viewRevision]);

  useEffect(() => {
    const root = rootRef.current;
    const host = hostRef.current;
    const initial = initialTagRef.current;
    const current = currentTagRef.current;
    if (!root || !host || !initial || !current) return;
    let scene: BodyScene | null = null;
    let timer = 0;
    // La escena se arma después del primer cuadro: el contenedor se pinta ya y recién entonces se bloquea armando la
    // plantilla. De paso, el doble montaje de React en desarrollo se cancela acá y nunca llega a crear dos contextos.
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        try {
          scene = createBodyScene({
            root,
            host,
            tags: { initial, current },
            props: propsRef.current,
            onReady: () => setStatus('ready'),
            onLoading: (fraction) => {
              setProgress(fraction);
              setStatus('loading');
            },
            onFail: (error) => {
              sceneRef.current?.dispose();
              sceneRef.current = null;
              // Una descarga que falló (corte de red, sesión vencida) no es culpa del navegador: se puede reintentar.
              if (error instanceof Error && error.name === 'MannequinLoadError') {
                setStatus('offline');
                return;
              }
              // Queda en la consola (y de ahí en Sentry) para poder diagnosticar por qué falló en ese equipo.
              console.error(error);
              setStatus('failed');
            },
            onContextLost: (lost) => setStatus(lost ? 'paused' : 'ready'),
          });
          sceneRef.current = scene;
        } catch (error) {
          // Sin WebGL 2 es lo esperable en equipos viejos: no es un error para reportar.
          if (!(error instanceof Error && error.message === 'sin WebGL 2')) console.error(error);
          setStatus('failed');
        }
      }, 0);
    });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [attempt]);

  // Sin WebGL (o si falló): un cartel de texto en el mismo lugar. No es una imagen: así lo leen los lectores de pantalla.
  if (status === 'failed') {
    return (
      <div className={cn('relative overflow-hidden', STUDIO, className)}>
        <p className={cn(NOTICE, 'text-foreground')}>
          Este navegador no puede mostrar la figura 3D. Tus números están abajo.
        </p>
      </div>
    );
  }
  if (status === 'offline') {
    return (
      <div className={cn('relative overflow-hidden', STUDIO, className)}>
        <div role="alert" className={cn(NOTICE, 'content-center gap-3 text-foreground')}>
          <p>No pudimos cargar la figura. Revisá tu conexión y probá de nuevo.</p>
          <Button
            type="button"
            variant="outline"
            className="justify-self-center"
            onClick={() => {
              setProgress(null);
              setStatus('loading');
              setAttempt((n) => n + 1);
            }}
          >
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const scene = sceneRef.current;
    if (!scene || event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    // Las flechas hacen lo mismo que arrastrar hacia ese lado.
    if (event.key === 'ArrowLeft') scene.nudge(TURN, 0, 1);
    else if (event.key === 'ArrowRight') scene.nudge(-TURN, 0, 1);
    else if (event.key === 'ArrowUp') scene.nudge(0, TILT, 1);
    else if (event.key === 'ArrowDown') scene.nudge(0, -TILT, 1);
    else if (event.key === '+' || event.key === '=') scene.nudge(0, 0, ZOOM);
    else if (event.key === '-' || event.key === '_') scene.nudge(0, 0, 1 / ZOOM);
    else if (event.key === 'Home') scene.resetView();
    else return;
    event.preventDefault(); // que las flechas no muevan también la página
  };

  return (
    <div className="relative">
      <div
        ref={rootRef}
        // En pausa hay un cartel para leer: deja de ser una imagen.
        role={status === 'paused' ? 'group' : 'img'}
        aria-label={label}
        aria-describedby={hintId}
        // Mientras se arma la figura todavía no hay nada dibujado: el lector de pantalla lo anuncia como "ocupado".
        aria-busy={status === 'loading'}
        tabIndex={0}
        onKeyDown={onKeyDown}
        data-view={view}
        data-status={status}
        className={cn(
          'relative isolate overflow-hidden outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring',
          STUDIO,
          className,
        )}
      >
        {/* Acá la escena cuelga el lienzo (aria-hidden): lo crea y lo saca ella, React no lo toca. */}
        <div ref={hostRef} className="absolute inset-0" />
        <span id={hintId} className="sr-only">
          Girá con las flechas, acercá y alejá con más y menos. Inicio restablece la vista.
        </span>
        {/* La escena los ubica sobre cada cuerpo y los muestra solo en la comparación lado a lado. */}
        <span
          ref={initialTagRef}
          hidden
          className={cn(PILL, 'pointer-events-none absolute -translate-x-1/2 -translate-y-full')}
        >
          {simulation ? 'Base' : 'Inicial'}
        </span>
        <span
          ref={currentTagRef}
          hidden
          className={cn(PILL, 'pointer-events-none absolute -translate-x-1/2 -translate-y-full')}
        >
          {simulation ? 'Simulación' : 'Actual'}
        </span>
        {compare?.mode === 'ghost' && status === 'ready' ? (
          <p className={cn(PILL, 'pointer-events-none absolute top-2 right-2 flex items-center gap-1.5')}>
            <span aria-hidden className="size-3 rounded-full border-2 border-ring" />
            Inicial
            <span aria-hidden className="ml-1.5 size-3 rounded-full bg-[#d6d9d6] ring-1 ring-foreground/25" />
            Actual
          </p>
        ) : null}
        {status === 'loading' ? (
          <p className={cn(NOTICE, 'pointer-events-none text-foreground/70 motion-safe:animate-pulse')}>
            {progress === null ? 'Armando la figura…' : `Cargando la figura… ${Math.round(progress * 100)} %`}
          </p>
        ) : null}
        {status === 'paused' ? (
          <p className={cn(NOTICE, 'bg-background/80 text-foreground')}>
            La figura 3D se pausó. Tus números están abajo.
          </p>
        ) : null}
      </div>
      {status === 'ready' && (
        <div className="@container mt-2 flex flex-wrap items-center justify-between gap-1">
          {children}
          <span className="hidden text-xs text-muted-foreground @min-[28rem]:block">Arrastrá para girar</span>
          <div
            role="group"
            aria-label="Cámara"
            className="flex rounded-full border bg-background max-[360px]:[&>button]:w-10"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full text-lg"
              aria-label="Alejar"
              title="Alejar"
              onClick={() => sceneRef.current?.nudge(0, 0, 1 / ZOOM)}
            >
              −
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full text-lg"
              aria-label="Acercar"
              title="Acercar"
              onClick={() => sceneRef.current?.nudge(0, 0, ZOOM)}
            >
              +
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rounded-full"
              aria-label="Restablecer vista"
              title="Restablecer vista"
              onClick={() => sceneRef.current?.resetView()}
            >
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 9a9 9 0 1 1 2 9M3 3v6h6" />
              </svg>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Estado efímero. Se parte del borrador actual, incluidos los ajustes de músculo y de forma.
function Simulation({ sex, measures, shape = BODY_SHAPE_NEUTRAL, view = 'front' }: BodyViewerProps) {
  const { min, max, step } = BODY_LIMITS.weight;
  const start = Math.min(max, Math.max(min, measures.weight));
  const [weight, setWeight] = useState(start);
  const [typing, setTyping] = useState<string | null>(null);
  const [draft, setDraft] = useState(shape);
  const [angle, setAngle] = useState(view);
  const [viewRevision, setViewRevision] = useState(0);
  function selectView(next: typeof angle) {
    if (next === angle) setViewRevision((n) => n + 1);
    else setAngle(next);
  }
  const [compare, setCompare] = useState(false);
  const [zone, setZone] = useState<BodyZone | null>(null);
  const { draw, notices } = simulateBody(sex, measures, weight, shape, draft);
  const id = useId();
  const slider =
    'h-11 min-w-0 w-full cursor-pointer rounded-full accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring';
  const delta = weight - measures.weight;
  return (
    <div className="grid min-w-0 gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 lg:grid-cols-[1.2fr_1fr] lg:gap-6">
      <div className="sticky top-[calc(3.375rem+max(0.5rem,env(safe-area-inset-top)))] z-[1] min-w-0 self-start bg-card pb-1 [@media(max-height:480px)]:static">
        <BodyViewport
          sex={sex}
          measures={draw}
          shape={draft}
          simulation
          view={angle}
          viewRevision={viewRevision}
          compare={compare ? { mode: 'side', measures, shape } : null}
          highlight={zone}
          label={`Figura 3D simulada con ${number.format(draw.weight)} kg${compare ? ', junto a la figura base' : ''}.`}
          className="h-[clamp(11rem,31dvh,26rem)] w-full rounded-2xl lg:h-[min(62dvh,37rem)]"
        >
          <div className="flex rounded-full bg-muted" role="group" aria-label="Vista de la simulación">
            {(
              [
                ['front', 'Frente'],
                ['side', 'Perfil'],
                ['back', 'Espalda'],
              ] as const
            ).map(([key, label]) => (
              <Button
                type="button"
                key={key}
                variant={angle === key ? 'brand' : 'ghost'}
                className="rounded-full px-2 text-xs max-[360px]:px-1.5 lg:px-3 lg:text-sm"
                aria-pressed={angle === key}
                onClick={() => selectView(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        </BodyViewport>
      </div>
      <div className="grid min-w-0 content-center gap-1 lg:gap-4 max-lg:[&_:is(input,button)]:scroll-mt-[calc(31dvh+8rem)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label id={id} htmlFor={`${id}-kg`} className="block text-sm font-medium text-muted-foreground">
              Peso simulado
            </label>
            <Input
              id={`${id}-kg`}
              inputMode="decimal"
              autoComplete="off"
              value={typing ?? number.format(weight)}
              className="mr-1 inline-block w-[4.7rem] px-1 text-center text-xl font-bold tabular-nums md:text-xl"
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                const text = e.target.value;
                setTyping(text);
                const next = parseMeasure(text);
                if (next >= min && next <= max) setWeight(roundMeasure(next));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              onBlur={() => {
                if (typing === null) return;
                const next = parseMeasure(typing);
                if (Number.isFinite(next)) setWeight(roundMeasure(Math.min(max, Math.max(min, next))));
                setTyping(null);
              }}
            />
            <strong>kg</strong>
            {Math.abs(delta) >= 0.05 && (
              <span className="ml-2 text-xs tabular-nums text-muted-foreground">
                {delta > 0 ? '+' : ''}
                {number.format(delta)} kg
              </span>
            )}
          </div>
          <Button
            type="button"
            variant={compare ? 'brand' : 'outline'}
            className="rounded-full"
            aria-pressed={compare}
            onClick={() => setCompare(!compare)}
          >
            Comparar
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="rounded-full text-lg"
            aria-label="Restar un kilo"
            disabled={weight <= min}
            onClick={() => setWeight(Math.max(min, weight - 1))}
          >
            −
          </Button>
          <input
            aria-labelledby={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={weight}
            className={slider}
            aria-valuetext={`${number.format(weight)} kg`}
            onChange={(e) => setWeight(Number(e.target.value))}
          />
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="rounded-full text-lg"
            aria-label="Sumar un kilo"
            disabled={weight >= max}
            onClick={() => setWeight(Math.min(max, weight + 1))}
          >
            +
          </Button>
        </div>
        <dl className="grid grid-cols-3 divide-x rounded-2xl bg-muted py-2 text-center">
          {(['chest', 'waist', 'arm'] as const).map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted-foreground">{BODY_LABELS[key].label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{number.format(draw[key])} cm</dd>
            </div>
          ))}
        </dl>
        <fieldset className="grid min-w-0 grid-cols-2 gap-x-5">
          <legend className="mb-2 font-semibold">Grasa por zona</legend>
          {BODY_ZONES.map((key) => {
            const level = draft[key].fat;
            const label = bodyShapeLevelLabel(level);
            return (
              <label key={key} className="grid min-w-0">
                <span className="flex flex-wrap items-baseline justify-between gap-x-1 text-sm font-medium">
                  {BODY_ZONE_LABELS[key]} <span className="text-xs text-muted-foreground">{label}</span>
                </span>
                <input
                  type="range"
                  min={BODY_SHAPE_MIN}
                  max={BODY_SHAPE_MAX}
                  step="1"
                  value={level}
                  aria-label={`Grasa de ${BODY_ZONE_LABELS[key].toLowerCase()}`}
                  aria-valuetext={label}
                  className={slider}
                  onFocus={() => setZone(key)}
                  onPointerDown={() => setZone(key)}
                  onPointerUp={() => setZone(null)}
                  onPointerCancel={() => setZone(null)}
                  onBlur={() => setZone(null)}
                  onChange={(e) => setDraft({ ...draft, [key]: { ...draft[key], fat: Number(e.target.value) } })}
                />
              </label>
            );
          })}
        </fieldset>
        <p
          role="status"
          className={cn('min-h-8 text-xs', notices.length ? 'font-medium text-warning' : 'text-muted-foreground')}
        >
          {weight !== draw.weight
            ? `La figura usa ${number.format(draw.weight)} kg para la cadera y las piernas. Los contornos son aproximados.`
            : notices.length
              ? 'Algunas proporciones son aproximadas por los límites de la figura.'
              : 'Girá la figura y usá dos dedos para acercarla. Los contornos son orientativos.'}
        </p>
        <Button
          type="button"
          variant="outline"
          className="rounded-full"
          onClick={() => {
            setWeight(start);
            setTyping(null);
            setDraft(shape);
            setZone(null);
            setCompare(false);
            selectView(view);
          }}
        >
          Reiniciar simulación
        </Button>
      </div>
    </div>
  );
}
