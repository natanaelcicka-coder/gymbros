'use client';

import { useActionState } from 'react';
import {
  adjustInvoiceAction,
  assignPlanAction,
  cancelMembershipAction,
  clearPauseAction,
  pauseMembershipAction,
  voidInvoiceAction,
  type ActionState,
} from '@/server/actions/memberships';
import { voidPaymentAction } from '@/server/actions/payments';

const initial: ActionState = {};

function Feedback({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="text-sm text-success">
        Listo.
      </p>
    );
  }
  return null;
}

const small = 'h-8 rounded-md border border-input px-2 text-sm';

export function AssignPlanForm({
  gymId,
  slug,
  memberId,
  plans,
  today,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  plans: { id: string; name: string }[];
  today: string;
}) {
  const [state, action, pending] = useActionState(assignPlanAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <label className="grid gap-1 text-sm">
        Plan
        <select name="planId" required className={small}>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Desde
        <input type="date" name="startDate" defaultValue={today} required className={small} />
      </label>
      <button type="submit" disabled={pending || plans.length === 0} className="h-8 rounded-md border px-3 text-sm">
        {pending ? 'Asignando…' : 'Asignar plan'}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function MembershipActions({
  gymId,
  slug,
  memberId,
  membershipId,
  paused,
  today,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  membershipId: string;
  paused: boolean;
  today: string;
}) {
  const [pauseState, pauseAction, pausing] = useActionState(pauseMembershipAction, initial);
  const [clearState, clearAction, clearing] = useActionState(clearPauseAction, initial);
  const [cancelState, cancelAction, cancelling] = useActionState(cancelMembershipAction, initial);

  const hidden = (
    <>
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="membershipId" value={membershipId} />
    </>
  );

  return (
    <div className="grid gap-3 border-t pt-3">
      {paused ? (
        <form action={clearAction} className="flex items-center gap-2">
          {hidden}
          <button type="submit" disabled={clearing} className="h-8 rounded-md border px-3 text-sm">
            {clearing ? 'Reanudando…' : 'Reanudar (quitar la pausa)'}
          </button>
          <Feedback state={clearState} />
        </form>
      ) : (
        <form action={pauseAction} className="flex flex-wrap items-end gap-2">
          {hidden}
          <label className="grid gap-1 text-sm">
            Pausar desde
            <input type="date" name="from" defaultValue={today} required className={small} />
          </label>
          <label className="grid gap-1 text-sm">
            Hasta
            <input type="date" name="until" required className={small} />
          </label>
          <button type="submit" disabled={pausing} className="h-8 rounded-md border px-3 text-sm">
            {pausing ? 'Pausando…' : 'Pausar'}
          </button>
          <Feedback state={pauseState} />
        </form>
      )}

      <form action={cancelAction} className="flex flex-wrap items-end gap-2">
        {hidden}
        <label className="grid gap-1 text-sm">
          Dar de baja desde
          <input type="date" name="effectiveDate" defaultValue={today} required className={small} />
        </label>
        <label className="grid flex-1 gap-1 text-sm">
          Motivo
          <input name="reason" required minLength={3} maxLength={300} className={small} />
        </label>
        <button type="submit" disabled={cancelling} className="h-8 rounded-md border px-3 text-sm">
          {cancelling ? 'Dando de baja…' : 'Dar de baja'}
        </button>
        <Feedback state={cancelState} />
      </form>
      <p className="text-xs text-muted-foreground">La cuota del período en curso queda; las siguientes que ya salieron y no tienen pagos se anulan.</p>
    </div>
  );
}

export function InvoiceActions({
  gymId,
  slug,
  memberId,
  invoiceId,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  invoiceId: string;
}) {
  const [adjustState, adjustAction, adjusting] = useActionState(adjustInvoiceAction, initial);
  const [voidState, voidAction, voiding] = useActionState(voidInvoiceAction, initial);

  const hidden = (
    <>
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="invoiceId" value={invoiceId} />
    </>
  );

  return (
    <div className="grid gap-2 text-sm">
      <form action={adjustAction} className="flex flex-wrap items-end gap-2">
        {hidden}
        <label className="grid gap-1">
          Ajuste
          <select name="kind" className={small}>
            <option value="discount">Descuento</option>
            <option value="correction">Corrección</option>
          </select>
        </label>
        <label className="grid gap-1">
          Monto
          <input name="amount" required inputMode="decimal" placeholder="1.000" className={small} />
        </label>
        <label className="grid flex-1 gap-1">
          Motivo
          <input name="reason" required minLength={3} maxLength={300} className={small} />
        </label>
        <button type="submit" disabled={adjusting} className="h-8 rounded-md border px-3">
          {adjusting ? 'Ajustando…' : 'Aplicar'}
        </button>
        <Feedback state={adjustState} />
      </form>

      <form action={voidAction} className="flex flex-wrap items-end gap-2">
        {hidden}
        <label className="grid flex-1 gap-1">
          Motivo para anular la cuota
          <input name="reason" required minLength={3} maxLength={300} className={small} />
        </label>
        <button type="submit" disabled={voiding} className="h-8 rounded-md border px-3">
          {voiding ? 'Anulando…' : 'Anular cuota'}
        </button>
        <Feedback state={voidState} />
      </form>
    </div>
  );
}

export function PaymentVoidForm({
  gymId,
  slug,
  memberId,
  paymentId,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  paymentId: string;
}) {
  const [state, action, pending] = useActionState(voidPaymentAction, initial);
  return (
    <details className="basis-full sm:basis-auto">
      <summary className="cursor-pointer underline">Anular</summary>
      <form
        action={action}
        // Anular reabre las cuotas que pagaba: se confirma antes de mandar.
        onSubmit={(event) => {
          if (!window.confirm('¿Anular este pago? Las cuotas que cubría vuelven a quedar con deuda.')) {
            event.preventDefault();
          }
        }}
        className="mt-2 flex flex-wrap items-end gap-2"
      >
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="memberId" value={memberId} />
        <input type="hidden" name="paymentId" value={paymentId} />
        <label className="grid flex-1 gap-1">
          Motivo para anular el pago
          <input name="reason" required minLength={5} maxLength={300} className={small} />
        </label>
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3">
          {pending ? 'Anulando…' : 'Anular pago'}
        </button>
        <Feedback state={state} />
      </form>
    </details>
  );
}
