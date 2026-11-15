'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { BODY_SHAPE_NEUTRAL, type BodyMeasures, type BodySex, type BodyShape, type BodyZone } from '@gymbros/core';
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
  /** Zona que se resalta en el modelo: la de una medida (leyenda de zonas) o la de un ajuste de forma. */
  highlight?: keyof BodyMeasures | BodyZone | null;
  /** Texto para lectores de pantalla: el lienzo es una imagen, los números van aparte en la página. */
  label: string;
  className?: string;
};

// loading: todavía no hay figura · paused: el navegador se llevó el contexto WebGL · failed: no hay WebGL o falló.
type Status = 'loading' | 'ready' | 'paused' | 'failed';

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
            onFail: (error) => {
              // Queda en la consola (y de ahí en Sentry) para poder diagnosticar por qué falló en ese equipo.
              console.error(error);
              sceneRef.current?.dispose();
              sceneRef.current = null;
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
  }, []);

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
          Armando la figura…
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
