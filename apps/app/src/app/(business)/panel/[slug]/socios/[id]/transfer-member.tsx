'use client';

import { useActionState } from 'react';
import { ArrowRightLeft, Bell, CheckCircle2, ChevronDown, Clock } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { cancelTransferAction, requestTransferAction, type TransferState } from '@/server/actions/transfers';
import type { PendingTransfer, TransferTarget } from './transfer-targets';

const initial: TransferState = {};
// Mismo aspecto que <Input>: no hay un Select en @gymbros/ui.
const SELECT =
  'flex h-9 max-md:h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base shadow-xs outline-none md:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring';

/** Pasar al socio a otro gimnasio de la cadena. Solo se monta si quien mira puede hacerlo (ver transfer-targets). */
export function TransferMember({
  gymId,
  slug,
  memberId,
  memberName,
  linked,
  active,
  hasActivePlan,
  targets,
  pending,
}: {
  gymId: string;
  slug: string;
  memberId: string;
  memberName: string;
  linked: boolean;
  active: boolean;
  hasActivePlan: boolean;
  targets: TransferTarget[];
  /** El pase pendiente que ya estaba al abrir la ficha (sale de la base, no del formulario). */
  pending: PendingTransfer | null;
}) {
  // Arranca con el pase pendiente de la base: al recargar la ficha se sigue viendo y se puede cancelar.
  const [state, request, requesting] = useActionState<TransferState, FormData>(
    requestTransferAction,
    pending ? { status: 'pending', transferId: pending.transfer_id, toGymId: pending.to_gym_id } : initial,
  );
  const [cancelState, cancel, cancelling] = useActionState(cancelTransferAction, initial);
  const toName =
    targets.find((t) => t.gym_id === state.toGymId)?.name ??
    (pending?.to_gym_id === state.toGymId ? pending?.to_gym_name : undefined) ??
    'el otro gimnasio';
  const cancelled = !!state.transferId && cancelState.cancelledId === state.transferId;

  let body;
  if (state.status === 'completed') {
    // La ficha ya quedó archivada: el mensaje se queda para que se vea qué pasó.
    body = (
      <p role="status" className="flex items-start gap-2 rounded-2xl bg-muted p-3 text-sm">
        <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        <span>
          <span className="font-semibold">
            Listo: {memberName} ya es socio de {toName}.
          </span>{' '}
          Acá la ficha queda archivada con su historial y sus pagos.
        </span>
      </p>
    );
  } else if (state.status === 'pending' && !cancelled) {
    body = (
      <div className="grid gap-3 text-sm">
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
          <Clock aria-hidden className="size-3.5" />
          Pase pendiente
        </span>
        <p role="status">
          Le llegó un aviso a {memberName} para aceptar el pase a <span className="font-semibold">{toName}</span>. Hasta
          que responda, sigue siendo socio de este gimnasio.
        </p>
        <form action={cancel}>
          <input type="hidden" name="transferId" value={state.transferId} />
          <input type="hidden" name="slug" value={slug} />
          <Button type="submit" variant="outline" className="w-full max-md:rounded-full md:w-fit" disabled={cancelling}>
            {cancelling ? 'Cancelando…' : 'Cancelar el pase'}
          </Button>
        </form>
        {cancelState.error && (
          <p role="alert" className="text-destructive">
            {cancelState.error}
          </p>
        )}
      </div>
    );
  } else if (active && targets.length > 0) {
    body = (
      <details className="group rounded-xl border bg-card" open={!!state.error || cancelled}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"
          >
            <ArrowRightLeft className="size-4" />
          </span>
          <span className="grid min-w-0 flex-1">
            <span className="font-medium">Pasar a otro gimnasio de la cadena</span>
            <span className="text-xs text-muted-foreground">Se da de alta allá y acá queda archivado.</span>
          </span>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <form action={request} onSubmit={keepFormValues(request)} className="grid gap-4 border-t p-3 text-sm">
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="memberId" value={memberId} />
          {cancelled && (
            <p role="status" className="text-muted-foreground">
              Cancelaste el pase. {memberName} sigue en este gimnasio.
            </p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-to">Gimnasio de destino</Label>
            <select id="transfer-to" name="toGymId" required defaultValue="" className={SELECT}>
              <option value="" disabled>
                Elegí un gimnasio
              </option>
              {targets.map((t) => (
                <option key={t.gym_id} value={t.gym_id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-0.5 rounded-xl bg-muted px-3 py-2">
              <dt className="text-xs font-semibold">Viaja</dt>
              <dd className="text-muted-foreground">Nombre, teléfono, email y su cuenta de la App.</dd>
            </div>
            <div className="grid gap-0.5 rounded-xl bg-muted px-3 py-2">
              <dt className="text-xs font-semibold">Queda en este gimnasio</dt>
              <dd className="text-muted-foreground">
                Deudas, saldo a favor, plan y apto físico. Allá le asignan un plan de ese gimnasio.
              </dd>
            </div>
          </dl>
          {linked ? (
            <p className="flex items-start gap-2">
              <Bell aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              Le va a llegar un aviso para aceptar. El pase se hace cuando acepte.
            </p>
          ) : (
            <div className="grid gap-1">
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input type="checkbox" name="staffDeclared" required className="size-4" />
                El socio lo pidió
              </label>
              <p className="text-xs text-muted-foreground">
                No tiene la App, así que no puede aceptarlo él: el pase se hace en el acto y queda registrado quién lo
                confirmó.
              </p>
            </div>
          )}
          {hasActivePlan && (
            <p role="alert" className="text-destructive">
              Tiene un plan activo en este gimnasio. Dalo de baja antes de pasarlo.
            </p>
          )}
          {state.error && (
            <p role="alert" className="text-destructive">
              {state.error}
            </p>
          )}
          <Button
            type="submit"
            disabled={requesting || hasActivePlan}
            className="w-full rounded-full bg-brand font-semibold text-brand-foreground hover:bg-brand/85 md:w-fit"
          >
            {requesting ? 'Pasando…' : linked ? 'Pedirle que acepte' : 'Pasar ahora'}
          </Button>
        </form>
      </details>
    );
  } else {
    return null;
  }

  return (
    <Card className="rounded-3xl">
      <CardHeader>
        <CardTitle>Cadena</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
