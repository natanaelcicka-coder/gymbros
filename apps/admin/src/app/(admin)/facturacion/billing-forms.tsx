'use client';

import { useActionState, useState } from 'react';
import { invoiceAction, issueInvoiceAction, type BillingState } from '@/server/actions/billing';

const initial: BillingState = {};

const field = 'h-8 rounded-md border px-2 text-sm';

export function IssueInvoice({ gyms }: { gyms: { gym_id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(issueInvoiceAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
      <label className="grid gap-1 text-sm md:col-span-2">
        Gimnasio
        <select name="gymId" required className={field}>
          {gyms.map((gym) => (
            <option key={gym.gym_id} value={gym.gym_id}>
              {gym.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Desde
        <input type="date" name="periodStart" required className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Hasta
        <input type="date" name="periodEnd" required className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Vence
        <input type="date" name="dueDate" required className={field} />
      </label>
      <label className="grid gap-1 text-sm md:col-span-2">
        Monto (vacío = precio del plan)
        <input name="amount" inputMode="decimal" className={field} />
      </label>
      <div className="flex items-end md:col-span-3">
        <button type="submit" disabled={pending} className="h-8 w-fit rounded-md border px-3 text-sm">
          {pending ? 'Emitiendo…' : 'Emitir factura'}
        </button>
      </div>
      {state.error && <p className="text-sm text-destructive md:col-span-5">{state.error}</p>}
      {state.ok && <p className="text-sm text-success md:col-span-5">{state.ok}</p>}
    </form>
  );
}

export function InvoiceActions({ invoiceId, status }: { invoiceId: string; status: string }) {
  const [payState, payAction, paying] = useActionState(invoiceAction, initial);
  const [voidState, voidAction, voiding] = useActionState(invoiceAction, initial);
  const [caeState, caeAction, caeing] = useActionState(invoiceAction, initial);
  // La clave se genera al abrir la fila: doble clic no duplica el pago.
  const [clave, setClave] = useState(() => crypto.randomUUID());
  // Se renueva solo tras un cobro confirmado: si no, el segundo pago parcial se descarta por repetido.
  const [seen, setSeen] = useState(payState);
  if (payState !== seen) {
    setSeen(payState);
    if (payState.ok) setClave(crypto.randomUUID());
  }

  return (
    <div className="grid gap-2">
      {status !== 'void' && status !== 'paid' && (
        <form action={payAction} className="flex flex-wrap items-end gap-1">
          <input type="hidden" name="tipo" value="pago" />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input type="hidden" name="clave" value={clave} />
          <input name="monto" placeholder="Monto" inputMode="decimal" required className={`${field} w-28`} />
          <select name="medio" required className={field} defaultValue="transfer">
            <option value="transfer">Transferencia</option>
            <option value="cash">Efectivo</option>
            <option value="mercadopago">Mercado Pago</option>
            <option value="other">Otro</option>
          </select>
          <input type="date" name="fecha" className={field} />
          <button type="submit" disabled={paying} className="h-8 rounded-md border px-2 text-sm">
            Cobrar
          </button>
          {payState.error && <p className="w-full text-xs text-destructive">{payState.error}</p>}
          {payState.ok && <p className="w-full text-xs text-success">{payState.ok}</p>}
        </form>
      )}

      {status !== 'void' && (
        <form action={caeAction} className="flex flex-wrap items-end gap-1">
          <input type="hidden" name="tipo" value="cae" />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input
            name="cae"
            placeholder="CAE (14 dígitos)"
            inputMode="numeric"
            maxLength={14}
            required
            className={`${field} w-40`}
          />
          <button type="submit" disabled={caeing} className="h-8 rounded-md border px-2 text-sm">
            Cargar CAE
          </button>
          {caeState.error && <p className="w-full text-xs text-destructive">{caeState.error}</p>}
          {caeState.ok && <p className="w-full text-xs text-success">{caeState.ok}</p>}
        </form>
      )}

      {status !== 'void' && (
        <form
          action={voidAction}
          // Anular no se deshace: se pide confirmación antes de mandar.
          onSubmit={(event) => {
            if (!window.confirm('¿Anular esta factura? No se puede deshacer.')) event.preventDefault();
          }}
          className="flex flex-wrap items-end gap-1"
        >
          <input type="hidden" name="tipo" value="anular" />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input
            name="motivo"
            placeholder="Motivo de la anulación"
            required
            minLength={5}
            className={`${field} w-56`}
          />
          <button type="submit" disabled={voiding} className="h-8 rounded-md border px-2 text-sm">
            Anular
          </button>
          {voidState.error && <p className="w-full text-xs text-destructive">{voidState.error}</p>}
          {voidState.ok && <p className="w-full text-xs text-success">{voidState.ok}</p>}
        </form>
      )}
    </div>
  );
}
