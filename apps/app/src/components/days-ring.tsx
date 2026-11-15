/** Anillo de la cuota: se vacía a medida que se acerca el vencimiento. Decorativo: el texto de al lado lo dice. */
export function DaysRing({ days, fraction }: { days: number; fraction: number }) {
  const r = 34;
  const length = 2 * Math.PI * r;
  return (
    <span aria-hidden className="relative grid size-20 shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="7" className="stroke-brand-foreground/15" />
        <circle
          cx="40"
          cy="40"
          r={r}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - fraction)}
          className="stroke-brand-foreground"
        />
      </svg>
      <span className="grid text-center leading-none">
        <span className="text-2xl font-black tabular-nums">{days < 0 ? '!' : days}</span>
        <span className="text-[10px] font-semibold uppercase">
          {days < 0 ? 'vencida' : days === 1 ? 'día' : 'días'}
        </span>
      </span>
    </span>
  );
}
