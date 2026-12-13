'use client';

import { startTransition, useActionState, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { formatDate, formatMoney, gymToday, toAmountString } from '@gymbros/core';
import { registerPaymentAction, type PaymentState } from '@/server/actions/payments';

const initial: PaymentState = {};

const METHODS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'transfer', label: 'Transferencia' },
  { value: 'mercadopago_gym', label: 'Mercado Pago del gimnasio' },
  { value: 'card', label: 'Tarjeta' },
  { value: 'other', label: 'Otro' },
] as const;

const linkButton = 'inline-flex min-h-11 items-center rounded-md px-4 text-sm';

function confirmationLabel(value: string) {
  try {
    const amount = toAmountString(value);
    if (amount !== '0.00') return 'Confirmar cobro · ' + formatMoney(amount);
  } catch {
    // El monto puede estar incompleto mientras se escribe.
  }
  return 'Confirmar cobro';
}

export function PaymentForm({
  gymId,
  slug,
  memberId,
  memberName,
  debt,
  today,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  memberName: string;
  debt: string;
  today: string;
}) {
  // Un envío anterior a que cargue el JavaScript va por la acción del <form> y React sí lo resetea: no se deja confirmar antes.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  // Sin el catch, un corte de red tira la pantalla a error.tsx y el reintento monta un formulario con otra clave: cobro doble.
  const [state, action, pending] = useActionState(
    (prev: PaymentState, formData: FormData) =>
      registerPaymentAction(prev, formData).catch((): PaymentState => ({
        error: 'Sin conexión. Probá de nuevo: el cobro no se duplica.',
      })),
    initial,
  );
  // Se genera al abrir el formulario y sobrevive al error: un doble clic o un reintento no duplican el cobro.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const hasDebt = Number(debt) > 0;

  const [amount, setAmount] = useState(hasDebt ? debt.replace('.', ',') : '');
  const { receipt } = state;

  if (state.ok) {
    return (
      <div role="status" className="grid min-w-0 gap-3 rounded-lg border p-4 wrap-anywhere">
        {/* El formulario desaparece con el foco adentro: se lo pasa al aviso, que así el lector de pantalla lee. */}
        <p ref={(el) => el?.focus()} tabIndex={-1} className="text-lg font-medium outline-none">
          Listo. Cobro registrado.
        </p>
        {receipt ? (
          <div className="grid gap-1">
            <p className="text-3xl font-bold tabular-nums">{formatMoney(receipt.amount)}</p>
            <p>
              {METHODS.find((method) => method.value === receipt.method)?.label ?? 'Otro'} ·{' '}
              {formatDate(gymToday(new Date(receipt.paid_at)))}
            </p>
          </div>
        ) : (
          <p>Consultá los detalles en la ficha del socio.</p>
        )}
        <p className="text-sm text-muted-foreground">
          Comprobante interno de {memberName}. No es un comprobante fiscal.
        </p>
        <div className="flex flex-wrap gap-2">
          {/* Vuelve al buscador de Cobrar, que abre con el campo enfocado. */}
          <Link className={`${linkButton} bg-primary text-primary-foreground`} href={`/panel/${slug}/cobros/registrar`}>
            Registrar otro
          </Link>
          <Link className={`${linkButton} border`} href={`/panel/${slug}/socios/${memberId}`}>
            Ver la ficha
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form
      action={action}
      // React resetea un <form action> al terminar, también con error: monto, medio y fecha volvían a lo sugerido y el reintento cobraba otra cosa.
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      data-payment-form
      className="grid min-w-0 max-w-md gap-3.5"
    >
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-card-foreground md:rounded-lg">
        <div className="grid min-w-0 flex-1 gap-1">
          <span className="wrap-anywhere font-medium">{memberName}</span>
          <span className="text-sm text-muted-foreground">
            Saldo pendiente: <span className="wrap-anywhere">{hasDebt ? formatMoney(debt) : 'nada pendiente'}</span>
          </span>
        </div>
        <Link
          className="inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          href={`/panel/${slug}/cobros/registrar`}
        >
          Cambiar<span className="sr-only"> de socio</span>
        </Link>
      </div>

      <label className="grid gap-1.5 text-sm">
        Monto
        {/* text-3xl! le gana a la regla de 16 px de los campos en el celular: el monto se tiene que leer de lejos. */}
        <input
          name="amount"
          required
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className="h-16 w-full min-w-0 rounded-2xl border bg-card px-4 text-3xl! font-semibold tabular-nums md:h-11 md:rounded-md md:bg-transparent md:px-3 md:text-lg! md:font-normal"
        />
        <span className="text-xs text-muted-foreground">Incluye todo el saldo pendiente. Podés editarlo.</span>
      </label>

      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">Medio de pago</legend>
        {/* El radio nativo queda visible: el elegido se ve por el punto y el peso, no solo por el color del borde. */}
        <div className="grid grid-cols-2 gap-2">
          {METHODS.map((method) => (
            <label
              key={method.value}
              className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-xl border bg-card px-2 py-2 wrap-anywhere text-sm text-card-foreground has-[:checked]:border-primary has-[:checked]:font-semibold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            >
              <input
                type="radio"
                name="method"
                value={method.value}
                defaultChecked={method.value === 'cash'}
                className="size-5 shrink-0 accent-primary"
              />
              {method.label}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="grid gap-1.5 text-sm">
        Fecha
        <input
          type="date"
          name="paidAt"
          defaultValue={today}
          max={today}
          required
          className="h-11 w-full min-w-0 rounded-md border px-3 text-base"
        />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      {/* En el celular queda pegado arriba de la barra de pestañas: con el teclado abierto, Confirmar no se pierde. */}
      <div className="sticky bottom-[var(--tab-bar-h)] z-20 -mx-4 border-t bg-background px-4 pt-2 pb-5 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <button
          type="submit"
          disabled={pending || !hydrated}
          className="min-h-12 w-full rounded-full bg-brand px-2 py-2 text-sm font-semibold text-brand-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 md:h-11 md:rounded-md md:bg-primary md:font-normal md:text-primary-foreground"
        >
          {pending ? 'Registrando…' : confirmationLabel(amount)}
        </button>
      </div>
    </form>
  );
}
