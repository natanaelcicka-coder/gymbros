'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  BODY_SHAPE_NEUTRAL,
  type BodyExtra,
  type BodyMeasures,
  type BodySex,
  type BodyShape,
  type BodyZone,
} from '@gymbros/core';
import { Button } from '../components/button';
import { cn } from '../lib/utils';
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

/**
 * Visor 3D del maniquí. Se carga siempre con next/dynamic y ssr: false. Crea un solo WebGLRenderer, lo libera al
 * desmontar y dibuja a demanda (cuando cambian las props, el tamaño o la cámara), no en un bucle.
 */
export default function BodyViewer({
  sex,
  measures,
  shape = BODY_SHAPE_NEUTRAL,
  compare = null,
  view = 'front',
  highlight = null,
  label,
  className,
}: BodyViewerProps) {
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
    else return;
    event.preventDefault(); // que las flechas no muevan también la página
  };

  return (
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
        Con las flechas girás la figura; con más y menos la acercás o la alejás.
      </span>
      {/* La escena los ubica sobre cada cuerpo y los muestra solo en la comparación lado a lado. */}
      <span
        ref={initialTagRef}
        hidden
        className={cn(PILL, 'pointer-events-none absolute -translate-x-1/2 -translate-y-full')}
      >
        Inicial
      </span>
      <span
        ref={currentTagRef}
        hidden
        className={cn(PILL, 'pointer-events-none absolute -translate-x-1/2 -translate-y-full')}
      >
        Actual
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
  );
}
