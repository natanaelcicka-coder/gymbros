import { cn } from '@gymbros/ui';
import { StatusPill } from '@/components/admin-ui';

export type Promo = {
  id: string;
  code: string;
  kind: string;
  plan_code: string | null;
  plan_name: string | null;
  free_days: number | null;
  percent_off: number | null;
  discount_months: number | null;
  expires_on: string | null;
  max_redemptions: number | null;
  active: boolean;
  note: string | null;
  created_at: string;
  redemptions: number;
  last_redeemed_at: string | null;
};

export function PromoStatus({ active }: { active: boolean }) {
  return <StatusPill tone={active ? 'success' : 'neutral'}>{active ? 'Activo' : 'Pausado'}</StatusPill>;
}

export const usesLabel = (promo: Promo) =>
  promo.max_redemptions ? `${promo.redemptions} de ${promo.max_redemptions}` : `${promo.redemptions} (sin cupo)`;

// Conteo de usos, no plata: se puede calcular en JS.
export const usesPercent = (promo: Promo) =>
  promo.max_redemptions ? Math.min(100, Math.round((promo.redemptions / promo.max_redemptions) * 100)) : 0;

/** "3 de 10" con una barra debajo. Sin cupo no hay barra: solo el número. La barra es decorativa, el texto manda. */
export function UsageMeter({ promo }: { promo: Promo }) {
  const full = promo.max_redemptions !== null && promo.redemptions >= promo.max_redemptions;
  return (
    <div className="grid w-28 gap-1.5">
      <span className="text-sm font-semibold tabular-nums">
        {usesLabel(promo)}
        {full && <span className="ml-1.5 text-xs font-medium text-muted-foreground">· cupo lleno</span>}
      </span>
      {promo.max_redemptions && (
        <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', full ? 'bg-highlight' : 'bg-foreground')}
            style={{ width: `${usesPercent(promo)}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** El código como ficha negra con letra lima en monoespaciada, como se lo dicta al dueño. */
export const codeChipClass =
  'inline-flex w-fit items-center rounded-lg bg-[#0b0b0b] px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-brand';
