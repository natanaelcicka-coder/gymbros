'use client';

import { useActionState, useState } from 'react';
import { Button, cn } from '@gymbros/ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { useFormAction } from '@/lib/use-form-action';
import { invoiceAction, issueInvoiceAction, type BillingState } from '@/server/actions/billing';

const initial: BillingState = {};

const field =
  'h-9 rounded-xl border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';
const labelText = 'text-sm font-semibold';
// En la tabla los campos van compactos (h-9); en el formulario suelto, del alto de los demás formularios (h-10).
const formField = cn(field, 'h-10 w-full');
const pill = 'h-9 rounded-full px-4';

export function IssueInvoice({ gymId }: { gymId: string }) {
  const [state, action, pending] = useActionState(issueInvoiceAction, initial);
  // Tras un error o el aviso de fechas que se pisan vuelve lo tipeado: React 19 resetea a estos defaultValue.
  const typed = state.values;
  return (
    <form action={action} className="grid gap-4 rounded-3xl border bg-card p-5 md:grid-cols-3">
      <input type="hidden" name="gymId" value={gymId} />
      <p className="font-bold md:col-span-3">Emitir una factura</p>
      <label className="grid gap-1.5">
        <span className={labelText}>Desde</span>
        <input type="date" name="periodStart" required defaultValue={typed?.periodStart} className={formField} />
      </label>
      <label className="grid gap-1.5">
        <span className={labelText}>Hasta</span>
        <input type="date" name="periodEnd" required defaultValue={typed?.periodEnd} className={formField} />
      </label>
      <label className="grid gap-1.5">
        <span className={labelText}>Vence</span>
        <input type="date" name="dueDate" required defaultValue={typed?.dueDate} className={formField} />
      </label>
      <label className="grid gap-1.5 md:col-span-2">
        <span className={labelText}>Monto (vacío = precio del plan, con el descuento vigente si tiene)</span>
        <input name="amount" inputMode="decimal" defaultValue={typed?.amount} className={formField} />
        <span className="text-xs text-muted-foreground">Escribilo como 50.000 o 50000,50.</span>
      </label>
      <div className="flex items-start md:pt-6">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5 font-semibold">
          {pending ? 'Emitiendo…' : 'Emitir factura'}
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm font-medium text-destructive md:col-span-3">
          <DangerIcon className="mt-px size-4" />
          {state.error}
        </p>
      )}
      {/* Fechas que se pisan con otra factura: se emite marcando la casilla y volviendo a enviar. La casilla lleva las
          fechas avisadas: si se cambian, el servidor vuelve a preguntar. */}
      {state.overlap && typed && (
        <label className="flex items-start gap-2 text-sm font-semibold md:col-span-3">
          <input
            type="checkbox"
            name="confirmOverlap"
            value={`${typed.periodStart}_${typed.periodEnd}`}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          Sí, emitirla igual aunque se pise con la otra factura.
        </label>
      )}
      {state.ok && (
        <p role="status" className="flex items-start gap-1.5 text-sm font-semibold text-success md:col-span-3">
          <OkIcon className="mt-px size-4" />
          {state.ok}
        </p>
      )}
    </form>
  );
}

export function InvoiceActions({
  invoiceId,
  status,
  hasPayments,
}: {
  invoiceId: string;
  status: string;
  /** Con pagos registrados la base no la anula (INVOICE_HAS_PAYMENTS): no se ofrece. */
  hasPayments: boolean;
}) {
  // Con error no se vacía: el reintento manda el medio y el monto que la persona eligió.
  const [payState, payForm, paying] = useFormAction(invoiceAction, initial);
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
    <div className="grid w-[12.5rem] gap-2 whitespace-normal">
      {status !== 'void' && status !== 'paid' && (
        <form {...payForm} className="grid grid-cols-[1fr_auto] items-center gap-1.5">
          <input type="hidden" name="tipo" value="pago" />
          <input type="hidden" name="invoiceId" value={invoiceId} />
          <input type="hidden" name="clave" value={clave} />
          <input
            name="monto"
            placeholder="Monto"
            aria-label="Monto cobrado"
            inputMode="decimal"
            required
            className={`${field} min-w-0`}
          />
          <Button type="submit" disabled={paying} className={pill}>
            Cobrar
          </Button>
          <div className="col-span-2 grid gap-1.5">
            <select name="medio" required aria-label="Medio de pago" className={field} defaultValue="transfer">
              <option value="transfer">Transferencia</option>
              <option value="cash">Efectivo</option>
              <option value="mercadopago">Mercado Pago</option>
              <option value="other">Otro</option>
            </select>
            <input type="date" name="fecha" aria-label="Fecha del cobro" className={`${field} min-w-0`} />
          </div>
          {payState.error && <p className="col-span-2 text-xs text-destructive">{payState.error}</p>}
          {payState.ok && <p className="col-span-2 text-xs text-success">{payState.ok}</p>}
        </form>
      )}

      {/* CAE y anular se usan poco: van plegados para que cada fila no ocupe media pantalla. */}
      {status !== 'void' && (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {hasPayments ? 'CAE' : 'CAE y anulación'}
          </summary>
          <div className="mt-2 grid gap-2">
            <form action={caeAction} className="flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="tipo" value="cae" />
              <input type="hidden" name="invoiceId" value={invoiceId} />
              <input
                name="cae"
                placeholder="CAE (14 dígitos)"
                aria-label="CAE (14 dígitos)"
                inputMode="numeric"
                maxLength={14}
                required
                className={`${field} min-w-0 flex-1`}
              />
              <Button type="submit" variant="outline" disabled={caeing} className={pill}>
                Cargar CAE
              </Button>
              {caeState.error && <p className="w-full text-xs text-destructive">{caeState.error}</p>}
              {caeState.ok && <p className="w-full text-xs text-success">{caeState.ok}</p>}
            </form>
            {!hasPayments && (
              <form
                action={voidAction}
                // Anular no se deshace: se pide confirmación antes de mandar.
                onSubmit={(event) => {
                  if (!window.confirm('¿Anular esta factura? No se puede deshacer.')) event.preventDefault();
                }}
                className="mt-1 flex flex-wrap items-center gap-1.5 border-t border-dashed pt-3"
              >
                <input type="hidden" name="tipo" value="anular" />
                <input type="hidden" name="invoiceId" value={invoiceId} />
                <input
                  name="motivo"
                  placeholder="Motivo de la anulación"
                  aria-label="Motivo de la anulación"
                  required
                  minLength={5}
                  maxLength={300}
                  className={`${field} min-w-0 flex-1`}
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={voiding}
                  className={`${pill} border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive`}
                >
                  Anular
                </Button>
                {voidState.error && <p className="w-full text-xs text-destructive">{voidState.error}</p>}
                {voidState.ok && <p className="w-full text-xs text-success">{voidState.ok}</p>}
              </form>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
