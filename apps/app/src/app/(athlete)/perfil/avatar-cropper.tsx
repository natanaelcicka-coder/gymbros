'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Minus, Move, Plus } from 'lucide-react';
import { frameSquare, type SquareArea } from '@/lib/square-jpeg';

const VIEW = 256; // lado del visor en px (el recorte sale en la resolución de la foto, no en esta)
const MAX_ZOOM = 4;

/**
 * Visor cuadrado para encuadrar la foto: se arrastra con el dedo o el mouse, se acerca con la barra (o la rueda) y con
 * el teclado (flechas mueven, + y − acercan). children recibe el recorte en píxeles de la imagen original (null hasta\n * que carga), para el botón de guardar.
 */
export function AvatarCropper({ src, children }: { src: string; children: (area: SquareArea | null) => ReactNode }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);

  const frame = size ? frameSquare(size.w, size.h, VIEW, zoom, offset.x, offset.y) : null;

  // Acercar o alejar manteniendo quieto el centro del visor.
  function zoomTo(next: number) {
    if (!size || !frame) return;
    const z = Math.min(MAX_ZOOM, Math.max(1, next));
    const ratio = z / zoom;
    const c = VIEW / 2;
    setOffset({ x: c - (c - frame.ox) * ratio, y: c - (c - frame.oy) * ratio });
    setZoom(z);
  }

  function move(dx: number, dy: number) {
    if (!frame) return;
    setOffset({ x: frame.ox + dx, y: frame.oy + dy });
  }

  return (
    <div className="grid justify-items-center gap-3">
      <div
        role="group"
        aria-label="Encuadre de la foto. Arrastrá para moverla; con el teclado, flechas para mover y más o menos para acercar."
        tabIndex={0}
        className="relative cursor-grab touch-none select-none active:cursor-grabbing overflow-hidden rounded-3xl bg-muted outline-none ring-offset-2 ring-offset-background focus-visible:ring-[3px] focus-visible:ring-ring"
        style={{ width: VIEW, height: VIEW }}
        onPointerDown={(event) => {
          if (!frame) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: frame.ox, oy: frame.oy };
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d || d.id !== event.pointerId) return;
          setOffset({ x: d.ox + event.clientX - d.x, y: d.oy + event.clientY - d.y });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onWheel={(event) => zoomTo(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1))}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 40 : 10;
          const keys: Record<string, () => void> = {
            ArrowLeft: () => move(step, 0),
            ArrowRight: () => move(-step, 0),
            ArrowUp: () => move(0, step),
            ArrowDown: () => move(0, -step),
            '+': () => zoomTo(zoom + 0.25),
            '=': () => zoomTo(zoom + 0.25),
            '-': () => zoomTo(zoom - 0.25),
          };
          const action = keys[event.key];
          if (action) {
            event.preventDefault();
            action();
          }
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), sin optimizar */}
        <img
          src={src}
          alt=""
          draggable={false}
          onLoad={(event) => {
            const { naturalWidth: w, naturalHeight: h } = event.currentTarget;
            // Arranca centrada, como el recorte automático de antes.
            const scale = VIEW / Math.min(w, h);
            setOffset({ x: (VIEW - w * scale) / 2, y: (VIEW - h * scale) / 2 });
            setSize({ w, h });
          }}
          className="pointer-events-none absolute left-0 top-0 max-w-none origin-top-left"
          style={
            frame && size
              ? {
                  width: size.w * frame.scale,
                  height: size.h * frame.scale,
                  transform: `translate(${frame.ox}px, ${frame.oy}px)`,
                }
              : { opacity: 0 }
          }
        />
        {/* Círculo de guía: así se va a ver en el carnet y en la recepción. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,0.45)]"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-2 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white"
        >
          <Move className="size-3" /> Arrastrá para mover
        </span>
      </div>

      <div className="flex w-full max-w-64 items-center gap-2">
        <button
          type="button"
          onClick={() => zoomTo(zoom - 0.25)}
          disabled={zoom <= 1}
          aria-label="Alejar"
          className="grid size-9 shrink-0 place-items-center rounded-full border hover:bg-accent disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Minus aria-hidden className="size-4" />
        </button>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={zoom}
          onChange={(event) => zoomTo(Number(event.target.value))}
          aria-label="Tamaño de la foto"
          className="min-w-0 flex-1 accent-[var(--color-foreground)]"
        />
        <button
          type="button"
          onClick={() => zoomTo(zoom + 0.25)}
          disabled={zoom >= MAX_ZOOM}
          aria-label="Acercar"
          className="grid size-9 shrink-0 place-items-center rounded-full border hover:bg-accent disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus aria-hidden className="size-4" />
        </button>
      </div>
      {children(frame?.area ?? null)}
    </div>
  );
}
