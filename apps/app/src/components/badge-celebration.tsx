'use client';

import { useEffect, useRef, useState } from 'react';
import { BADGE_NAME, badgeLevelLabel, badgeShort } from '@gymbros/core';
import { BadgeShield } from '@/components/medal';
import { BADGE_ART } from '@/lib/badge-art';
import { markBadgesSeenAction } from '@/server/actions/badges';
import type { EarnedBadge } from '@/lib/badges';

// Chispitas alrededor de la insignia: ángulo y distancia fijos (sin azar, así el servidor y el navegador coinciden).
const SPARKS = Array.from({ length: 14 }, (_, i) => ({
  angle: (360 / 14) * i,
  distance: 110 + (i % 3) * 22,
  delay: (i % 4) * 60,
  size: 6 + (i % 3) * 3,
}));

/**
 * Festejo de insignia nueva: la insignia sale con un rebote, gira un halo de su color y saltan chispitas.
 * Una a la vez si son varias. Al cerrar se marcan vistas. <dialog> modal: foco atrapado y Esc para cerrar.
 * Con "reducir movimiento" se muestra quieta.
 */
export function BadgeCelebration({ gymId, earned }: { gymId: string; earned: EarnedBadge[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  // Si subió varios niveles de una (la racha de 2 a 8 semanas), se festeja solo el más alto de cada insignia.
  const shown = earned.filter((b) => !earned.some((o) => o.badge === b.badge && o.level > b.level));
  const current = shown[index];

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open && earned.length) dialog.showModal();
  }, [earned.length]);

  if (!current) return null;
  const { Icon, colors } = BADGE_ART[current.badge];
  const last = index === shown.length - 1;

  // "¡Vamos!" y Esc terminan acá: se marcan vistas todas (también los niveles intermedios) y se cierra.
  function finish() {
    ref.current?.close();
    void markBadgesSeenAction(
      gymId,
      earned.map((b) => b.id),
    );
  }

  function next() {
    if (last) finish();
    else setIndex((i) => i + 1);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="festejo-titulo"
      onCancel={(e) => {
        e.preventDefault();
        finish();
      }}
      className="m-auto w-[min(22rem,calc(100vw-2rem))] overflow-visible rounded-3xl border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      {/* key: cada insignia nueva vuelve a correr la animación. */}
      <div
        key={current.id}
        className="relative grid justify-items-center gap-4 overflow-hidden rounded-3xl px-6 pb-6 pt-8 text-center"
      >
        <span aria-hidden className="relative grid size-48 place-items-center">
          {/* Halo: rayos del color de la insignia que giran despacio detrás. */}
          <span
            className="absolute inset-0 rounded-full opacity-60 motion-safe:animate-[badge-spin_9s_linear_infinite]"
            style={{
              background: `repeating-conic-gradient(${colors.ray} 0 10deg, transparent 10deg 20deg)`,
              maskImage: 'radial-gradient(circle, black 30%, transparent 70%)',
            }}
          />
          {SPARKS.map((s, i) => (
            <span
              key={i}
              className="absolute left-1/2 top-1/2 rounded-full opacity-0 motion-safe:animate-[badge-spark_900ms_ease-out_both]"
              style={
                {
                  width: s.size,
                  height: s.size,
                  background: i % 2 ? colors.ray : '#ffffff',
                  boxShadow: `0 0 8px ${colors.ray}`,
                  animationDelay: `${250 + s.delay}ms`,
                  '--spark-x': `${Math.cos((s.angle * Math.PI) / 180) * s.distance}px`,
                  '--spark-y': `${Math.sin((s.angle * Math.PI) / 180) * s.distance}px`,
                } as React.CSSProperties
              }
            />
          ))}
          <span className="relative w-32 motion-safe:animate-[badge-pop_700ms_cubic-bezier(.2,1.5,.4,1)_both]">
            <BadgeShield Icon={Icon} colors={colors} value={badgeShort(current.badge, current.level)} earned />
          </span>
        </span>
        <div className="grid gap-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {shown.length > 1 ? `Insignia nueva · ${index + 1} de ${shown.length}` : 'Insignia nueva'}
          </p>
          <h2 id="festejo-titulo" className="text-2xl font-black leading-tight">
            ¡{BADGE_NAME[current.badge].replace(/^¡|!$/g, '')}!
          </h2>
          <p className="text-sm text-muted-foreground">{badgeLevelLabel(current.badge, current.level)}</p>
        </div>
        <button
          type="button"
          onClick={next}
          autoFocus
          className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-brand px-6 font-bold text-brand-foreground hover:bg-brand/85 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          {last ? '¡Vamos!' : 'Siguiente'}
        </button>
      </div>
    </dialog>
  );
}
