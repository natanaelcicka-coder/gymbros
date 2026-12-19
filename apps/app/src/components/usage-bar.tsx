import { atLimit, nearLimit, overLimit } from '@/lib/gym-plan';

/**
 * Uso contra el límite del plan. Sin tope (max null) no hay barra. Desde el 90 % va en color de aviso
 * y muestra nearText («Llegaste al límite…» en el tope, overText si se pasó), siempre con texto.
 */
export function UsageBar({
  used,
  max,
  label,
  nearText,
  overText,
}: {
  used: number;
  max: number | null;
  label: string;
  nearText?: string;
  overText?: string;
}) {
  const near = nearLimit(used, max);
  // En el tope ya no está «cerca»: el mismo aviso con otro arranque.
  const atText = nearText?.replace('Estás cerca del límite', 'Llegaste al límite');
  const text = overLimit(used, max) ? (overText ?? atText) : atLimit(used, max) ? atText : nearText;
  return (
    <>
      {max !== null && (
        <div
          className="h-2 w-full overflow-hidden rounded bg-secondary"
          role="progressbar"
          aria-valuenow={used}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-label={label}
        >
          <div
            className={`h-full ${near ? 'bg-warning' : 'bg-primary'}`}
            style={{ width: `${Math.min(100, Math.round((used / max) * 100))}%` }}
          />
        </div>
      )}
      {near && text && <span className="text-sm text-warning">{text}</span>}
    </>
  );
}
