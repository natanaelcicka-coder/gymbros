'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { formatMoney } from '@gymbros/core';
import { registerPaymentAction, type PaymentState } from '@/server/actions/payments';

const initial: PaymentState = {};

const METHODS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'transfer', label: 'Transferencia' },
  { value: 'mercadopago_gym', label: 'Mercado Pago del gimnasio' },
  { value: 'card', label: 'Tarjeta' },
  { value: 'other', label: 'Otro' },
] as const;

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
  // Sin el catch, un corte de red tira la pantalla a error.tsx y el reintento monta un formulario con otra clave: cobro doble.
  const [state, action, pending] = useActionState(
    (prev: PaymentState, formData: FormData) =>
      registerPaymentAction(prev, formData).catch(
        (): PaymentState => ({ error: 'Sin conexión. Probá de nuevo: el cobro no se duplica.' }),
      ),
    initial,
  );
  // Se genera al abrir el formulario y sobrevive al error: un doble clic o un reintento no duplican el cobro.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const hasDebt = Number(debt) > 0;

  if (state.ok) {
    return (
      <div className="grid gap-3 rounded-lg border p-4">
        {/* El formulario desaparece con el foco adentro: se lo pasa al aviso, que así el lector de pantalla lee. */}
        <p ref={(el) => el?.focus()} tabIndex={-1} className="text-lg font-medium outline-none">
          Listo. Cobro registrado.
        </p>
        <p className="text-sm text-muted-foreground">
          Comprobante interno de {memberName}. No es un comprobante fiscal.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            className="h-9 rounded-md bg-primary px-4 text-sm leading-9 text-primary-foreground"
            href={`/panel/${slug}/socios`}
          >
            Registrar otro
          </Link>
          <Link className="h-9 rounded-md border px-4 text-sm leading-9" href={`/panel/${slug}/socios/${memberId}`}>
            Ver la ficha
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="grid max-w-md gap-4">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <div className="grid gap-1 rounded-lg border p-3">
        <span className="font-medium">{memberName}</span>
        <span className="text-sm text-muted-foreground">Deuda total: {hasDebt ? formatMoney(debt) : 'sin deuda'}</span>
      </div>

      <label className="grid gap-1.5 text-sm">
        Monto
        <input
          name="amount"
          required
          inputMode="decimal"
          defaultValue={hasDebt ? debt.replace('.', ',') : ''}
          className="h-11 rounded-md border px-3 text-lg"
        />
        <span className="text-xs text-muted-foreground">Sugerido: la deuda total. Podés cambiarlo.</span>
      </label>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Medio de pago</legend>
        {METHODS.map((method) => (
          <label key={method.value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="method"
              value={method.value}
              defaultChecked={method.value === 'cash'}
              className="size-4"
            />
            {method.label}
          </label>
        ))}
      </fieldset>

      <label className="grid gap-1.5 text-sm">
        Fecha
        <input
          type="date"
          name="paidAt"
          defaultValue={today}
          required
          className="h-9 rounded-md border px-3 text-base"
        />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="h-11 rounded-md bg-primary px-4 text-base text-primary-foreground"
      >
        {pending ? 'Registrando…' : 'Confirmar cobro'}
      </button>
    </form>
  );
}
