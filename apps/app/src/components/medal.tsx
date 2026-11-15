import type { LucideIcon } from 'lucide-react';

export type BadgeColors = { ring: string; ray: string; rayAlt: string; core: string; ink: string };

/**
 * Insignia: escudo con un emblema redondo (rayos de su color, ícono al centro) y el nivel en una pastilla.
 * Sin ganar, el emblema va en gris. Decorativa: lo que significa lo dice el texto del ítem.
 */
export function BadgeShield({
  Icon,
  colors,
  value,
  earned,
}: {
  Icon: LucideIcon;
  colors: BadgeColors;
  value: string;
  earned: boolean;
}) {
  return (
    <span aria-hidden className="relative grid aspect-[5/6] w-full place-items-start justify-items-center">
      {/* Escudo: arriba redondeado y abajo en punta. Mismo aspecto que el viewBox, así no se deforma. */}
      <svg viewBox="0 0 100 120" className="absolute inset-0 size-full fill-muted">
        <path d="M0 16Q0 0 16 0H84Q100 0 100 16V86L50 120 0 86Z" />
      </svg>
      <span
        className={`relative mt-[12%] grid aspect-square w-[64%] place-items-center rounded-full p-[7%] ${earned ? '' : 'opacity-35 grayscale'}`}
        style={{ background: colors.ring }}
      >
        <span
          className="grid size-full place-items-center rounded-full"
          style={{ background: `repeating-conic-gradient(${colors.ray} 0 7.5deg, ${colors.rayAlt} 7.5deg 15deg)` }}
        >
          <span
            className="grid size-[58%] place-items-center rounded-full border-[3px]"
            style={{ background: colors.core, borderColor: colors.ring, color: colors.ink }}
          >
            <Icon className="size-[56%]" strokeWidth={2.25} />
          </span>
        </span>
      </span>
      <span
        className={`absolute bottom-[24%] rounded-full bg-background px-2.5 py-0.5 text-sm font-black tabular-nums ${earned ? '' : 'text-muted-foreground'}`}
      >
        {value}
      </span>
    </span>
  );
}
