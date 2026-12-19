'use client';

import { useActionState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { SHARE_LEVELS } from '@/lib/chain-labels';
import {
  createChainAction,
  leaveChainAction,
  resolveGymInviteAction,
  setShareLevelAction,
  type ChainState,
} from '@/server/actions/chains';

const initial: ChainState = {};

export function Feedback({ state }: { state: ChainState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-success">
        <CheckCircle2 aria-hidden className="size-4 shrink-0" />
        {state.message}
      </p>
    );
  }
  return null;
}

/** Los dos niveles con su explicación. El radio nativo queda visible: el elegido no se marca solo por color. */
function ShareLevelFieldset({ name, defaultValue, legend }: { name: string; defaultValue?: string; legend: string }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {SHARE_LEVELS.map((level) => (
        <label
          key={level.value}
          className="flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3 text-sm has-[:checked]:border-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
        >
          <input
            type="radio"
            name={name}
            value={level.value}
            defaultChecked={level.value === defaultValue}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span className="grid gap-0.5">
            <span className="font-semibold">{level.label}</span>
            <span className="text-muted-foreground">{level.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function CreateChainForm({ gymId }: { gymId: string }) {
  const [state, action, pending] = useActionState(createChainAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <div className="grid gap-1.5">
        <Label htmlFor="chain-name">Nombre de la cadena</Label>
        <Input id="chain-name" name="name" required maxLength={80} placeholder="Por ejemplo: Iron Fit" />
      </div>
      <Feedback state={state} />
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? 'Creando…' : 'Crear la cadena'}
      </Button>
    </form>
  );
}

export function GymInviteForm({
  inviteId,
  chainName,
  suggested,
}: {
  inviteId: string;
  chainName: string;
  suggested: string | null;
}) {
  const [state, action, pending] = useActionState(resolveGymInviteAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-3">
      <input type="hidden" name="inviteId" value={inviteId} />
      <ShareLevelFieldset
        name="shareLevel"
        defaultValue={suggested ?? 'members'}
        legend={`Si aceptás, ¿qué le mostrás a ${chainName}?`}
      />
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="accept" disabled={pending}>
          Aceptar
        </Button>
        <Button type="submit" name="decision" value="reject" variant="outline" disabled={pending}>
          Rechazar
        </Button>
      </div>
    </form>
  );
}

export function ShareLevelForm({ gymId, current }: { gymId: string; current: string }) {
  const [state, action, pending] = useActionState(setShareLevelAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-xl gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <ShareLevelFieldset name="shareLevel" defaultValue={current} legend="Qué le mostrás a la cadena" />
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="w-fit">
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}

export function LeaveChainForm({ gymId, chainName }: { gymId: string; chainName: string }) {
  const [state, action, pending] = useActionState(leaveChainAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-0.5 size-4 shrink-0 accent-primary" />
        Quiero sacar mi gimnasio de {chainName}. La cadena deja de ver sus números; los datos del gimnasio no se tocan.
      </label>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="w-fit text-destructive">
        {pending ? 'Saliendo…' : 'Salir de la cadena'}
      </Button>
    </form>
  );
}
