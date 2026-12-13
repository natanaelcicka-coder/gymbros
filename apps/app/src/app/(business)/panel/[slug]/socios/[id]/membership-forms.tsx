'use client';

import { useActionState, useEffect, useRef, type ComponentType, type ReactNode } from 'react';
import { ChevronDown, CirclePause, CirclePlay, Gift, UserX } from 'lucide-react';
import { monthsBefore } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import {
  adjustInvoiceAction,
  assignPlanAction,
  cancelMembershipAction,
  clearPauseAction,
  endFreePassAction,
  grantFreePassAction,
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

// Mismo aspecto que <Input>: no hay un Select en @gymbros/ui.
const SELECT =
  'flex h-9 max-md:h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base shadow-xs outline-none md:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring';
// Botón de envío: pastilla ancha en el celular (dirección visual mobile), compacto en escritorio.
const SUBMIT = 'w-full max-md:rounded-full md:w-fit';
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 24];

function Hidden({ fields }: { fields: Record<string, string> }) {
  return Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}

/** Fila con ícono que se despliega en su formulario: la ficha no muestra tres formularios abiertos a la vez. */
function ActionRow({
  icon: Icon,
  title,
  hint,
  danger = false,
  children,
}: {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  title: string;
  hint: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden
          className={`grid size-9 shrink-0 place-items-center rounded-lg ${danger ? 'bg-destructive/10 text-destructive' : 'bg-accent text-accent-foreground'}`}
        >
          <Icon className="size-4" />
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="border-t p-3">{children}</div>
    </details>
  );
}

/** Acción de un toque (reanudar, quitar el pase): fila fija con su botón. */
function QuickRow({
  icon: Icon,
  title,
  hint,
  action,
  hidden,
  label,
  pendingLabel,
  pending,
  state,
}: {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  title: string;
  hint: string;
  action: (formData: FormData) => void;
  hidden: Record<string, string>;
  label: string;
  pendingLabel: string;
  pending: boolean;
  state: ActionState;
}) {
  return (
    <form action={action} className="grid gap-2 rounded-xl border bg-card px-3 py-2">
      <Hidden fields={hidden} />
      <div className="flex min-h-10 flex-wrap items-center gap-3">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
        >
          <Icon className="size-4" />
        </span>
        <span className="grid min-w-0 flex-1">
          <span className="font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="max-md:w-full max-md:rounded-full"
          disabled={pending}
        >
          {pending ? pendingLabel : label}
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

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
  const ref = useRef<HTMLFormElement>(null);
  // keepFormValues evita que React lo vacíe con un error; se vacía solo si se asignó, para no asignarlo dos veces.
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} onSubmit={keepFormValues(action)} className="grid gap-3">
      <Hidden fields={{ gymId, slug, memberId }} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="assign-plan">Plan</Label>
          <select id="assign-plan" name="planId" required className={SELECT}>
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="assign-start">Desde</Label>
          <Input
            id="assign-start"
            type="date"
            name="startDate"
            defaultValue={today}
            min={monthsBefore(today, 3)}
            aria-describedby="assign-start-hint"
            required
          />
        </div>
      </div>
      <p id="assign-start-hint" className="text-xs text-muted-foreground">
        Puede ser de hasta 3 meses atrás, por ejemplo si pagó el día 2 y lo cargás hoy. Las cuotas arrancan desde esa
        fecha.
      </p>
      <Button type="submit" variant="brand" className={SUBMIT} disabled={pending || plans.length === 0}>
        {pending ? 'Asignando…' : 'Asignar plan'}
      </Button>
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
  freePass,
  today,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  membershipId: string;
  paused: boolean;
  freePass: boolean;
  today: string;
}) {
  const [pauseState, pauseAction, pausing] = useActionState(pauseMembershipAction, initial);
  const [clearState, clearAction, clearing] = useActionState(clearPauseAction, initial);
  const [grantState, grantAction, granting] = useActionState(grantFreePassAction, initial);
  const [endState, endAction, ending] = useActionState(endFreePassAction, initial);
  const [cancelState, cancelAction, cancelling] = useActionState(cancelMembershipAction, initial);
  const grantRef = useRef<HTMLFormElement>(null);
  // Igual que al asignar: con error conserva la duración elegida y solo se vacía si el pase se dio.
  useEffect(() => {
    if (grantState.ok) grantRef.current?.reset();
  }, [grantState]);

  const hidden = { gymId, slug, memberId, membershipId };
  // Ids únicos por membresía: un socio puede tener más de un plan en la ficha.
  const id = (name: string) => `${name}-${membershipId}`;

  return (
    <div className="grid gap-2">
      {paused ? (
        <QuickRow
          icon={CirclePlay}
          title="Plan en pausa"
          hint="Al reanudar vuelve a entrar y a cobrarse."
          action={clearAction}
          hidden={hidden}
          label="Reanudar"
          pendingLabel="Reanudando…"
          pending={clearing}
          state={clearState}
        />
      ) : (
        <ActionRow
          icon={CirclePause}
          title="Pausar el plan"
          hint="No entra esos días. No se cobra la cuota que empiece en la pausa."
        >
          <form action={pauseAction} className="grid gap-3">
            <Hidden fields={hidden} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor={id('pause-from')}>Desde</Label>
                <Input id={id('pause-from')} type="date" name="from" defaultValue={today} min={today} required />
              </div>
              <div className="grid gap-1.5">
                {/* El fin es exclusivo: ese día el socio ya entra. */}
                <Label htmlFor={id('pause-until')}>Vuelve el</Label>
                <Input id={id('pause-until')} type="date" name="until" min={today} required />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Las cuotas que ya empezaron se cobran igual. Si adentro cae una renovación, esa cuota no se cobra y la
              pausa tiene que durar al menos la mitad del período del plan.
            </p>
            <Button type="submit" variant="outline" className={SUBMIT} disabled={pausing}>
              {pausing ? 'Pausando…' : 'Pausar'}
            </Button>
            <Feedback state={pauseState} />
          </form>
        </ActionRow>
      )}

      {freePass ? (
        <QuickRow
          icon={Gift}
          title="Tiene un pase libre"
          hint="Al quitarlo se le vuelve a cobrar."
          action={endAction}
          hidden={hidden}
          label="Quitar el pase"
          pendingLabel="Quitando…"
          pending={ending}
          state={endState}
        />
      ) : (
        <ActionRow icon={Gift} title="Dar pase libre" hint="Para un sorteo o un canje: entra sin pagar.">
          <form ref={grantRef} action={grantAction} onSubmit={keepFormValues(grantAction)} className="grid gap-3">
            <Hidden fields={hidden} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor={id('free-from')}>Desde</Label>
                <Input id={id('free-from')} type="date" name="from" defaultValue={today} min={today} required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={id('free-months')}>Duración</Label>
                <select id={id('free-months')} name="months" defaultValue="1" className={SELECT}>
                  {MONTHS.map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'mes' : 'meses'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Las cuotas sin pagar de esas fechas se anulan. Al terminar, se le vuelve a cobrar solo.
            </p>
            <Button type="submit" variant="brand" className={SUBMIT} disabled={granting}>
              {granting ? 'Otorgando…' : 'Dar pase libre'}
            </Button>
            <Feedback state={grantState} />
          </form>
        </ActionRow>
      )}

      <ActionRow icon={UserX} title="Dar de baja" hint="Deja de cobrarse desde la fecha que elijas." danger>
        <form
          action={cancelAction}
          onSubmit={(event) => {
            if (!window.confirm('¿Dar de baja este plan? No se puede deshacer.')) event.preventDefault();
          }}
          className="grid gap-3"
        >
          <Hidden fields={hidden} />
          <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
            <div className="grid gap-1.5">
              <Label htmlFor={id('cancel-date')}>Desde</Label>
              <Input
                id={id('cancel-date')}
                type="date"
                name="effectiveDate"
                defaultValue={today}
                min={today}
                required
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={id('cancel-reason')}>Motivo</Label>
              <Input id={id('cancel-reason')} name="reason" required minLength={3} maxLength={300} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            La cuota del período en curso queda; las siguientes que ya salieron y no tienen pagos se anulan. Si alguna
            se había pagado sola con saldo a favor, esa plata vuelve a saldo a favor.
          </p>
          <Button type="submit" variant="destructive" className={SUBMIT} disabled={cancelling}>
            {cancelling ? 'Dando de baja…' : 'Dar de baja'}
          </Button>
          <Feedback state={cancelState} />
        </form>
      </ActionRow>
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
  const adjustRef = useRef<HTMLFormElement>(null);
  // Con error conserva el tipo de ajuste; si se aplicó se vacía, para que un segundo clic no lo aplique dos veces.
  useEffect(() => {
    if (adjustState.ok) adjustRef.current?.reset();
  }, [adjustState]);

  const hidden = { gymId, slug, memberId, invoiceId };
  const id = (name: string) => `${name}-${invoiceId}`;

  return (
    <details className="group">
      <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-md border px-3 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring max-md:h-10 [&::-webkit-details-marker]:hidden">
        Ajustar
        <ChevronDown
          aria-hidden
          className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="mt-2 grid w-72 max-w-full gap-4 whitespace-normal">
        <form ref={adjustRef} action={adjustAction} onSubmit={keepFormValues(adjustAction)} className="grid gap-2">
          <Hidden fields={hidden} />
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor={id('kind')}>Ajuste</Label>
              <select id={id('kind')} name="kind" aria-describedby={id('kind-hint')} className={SELECT}>
                <option value="discount">Descuento</option>
                <option value="correction">Corrección</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={id('amount')}>Monto</Label>
              <Input id={id('amount')} name="amount" required inputMode="decimal" placeholder="1.000" />
            </div>
          </div>
          {/* El monto se escribe sin signo: el tipo de ajuste decide si resta o suma. */}
          <p id={id('kind-hint')} className="text-xs text-muted-foreground">
            El descuento le resta a la cuota. La corrección le suma (por ejemplo, un extra que faltó cobrar).
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor={id('reason')}>Motivo</Label>
            <Input id={id('reason')} name="reason" required minLength={3} maxLength={300} />
          </div>
          <Button type="submit" variant="outline" size="sm" className="w-fit" disabled={adjusting}>
            {adjusting ? 'Aplicando…' : 'Aplicar ajuste'}
          </Button>
          <Feedback state={adjustState} />
        </form>

        <form
          action={voidAction}
          onSubmit={(event) => {
            if (!window.confirm('¿Anular esta cuota? No se puede deshacer.')) event.preventDefault();
          }}
          className="grid gap-2 border-t pt-3"
        >
          <Hidden fields={hidden} />
          <div className="grid gap-1.5">
            <Label htmlFor={id('void-reason')}>Motivo para anular la cuota</Label>
            <Input id={id('void-reason')} name="reason" required minLength={3} maxLength={300} />
          </div>
          <Button type="submit" variant="destructive" size="sm" className="w-fit" disabled={voiding}>
            {voiding ? 'Anulando…' : 'Anular cuota'}
          </Button>
          <Feedback state={voidState} />
        </form>
      </div>
    </details>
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
        className="mt-2 grid gap-2 sm:max-w-sm"
      >
        <Hidden fields={{ gymId, slug, memberId, paymentId }} />
        <div className="grid gap-1.5">
          <Label htmlFor={`void-pay-${paymentId}`}>Motivo para anular el pago</Label>
          <Input id={`void-pay-${paymentId}`} name="reason" required minLength={5} maxLength={300} />
        </div>
        <Button type="submit" variant="destructive" size="sm" className="w-fit" disabled={pending}>
          {pending ? 'Anulando…' : 'Anular pago'}
        </Button>
        <Feedback state={state} />
      </form>
    </details>
  );
}
