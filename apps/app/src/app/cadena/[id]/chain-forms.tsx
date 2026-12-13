'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { Feedback } from '@/app/(business)/panel/[slug]/cadena/gym-chain-forms';
import { keepFormValues } from '@/components/keep-form-values';
import {
  addOwnGymAction,
  cancelChainGymInviteAction,
  closeChainAction,
  inviteChainStaffAction,
  inviteGymAction,
  removeGymAction,
  renameChainAction,
  revokeChainStaffAction,
  revokeChainStaffInviteAction,
  setChainStaffAccessAction,
  type ChainState,
} from '@/server/actions/chains';

const initial: ChainState = {};
// w-full min-w-0: sin esto el select toma el ancho de su opción más larga y estira la página en el celular.
const select = 'h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base md:h-9 md:text-sm';

type GymOption = { gym_id: string; name: string };

export function AddOwnGymForm({ chainId, gyms }: { chainId: string; gyms: GymOption[] }) {
  const [state, action, pending] = useActionState(addOwnGymAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-md gap-3">
      <input type="hidden" name="chainId" value={chainId} />
      <div className="grid gap-1.5">
        <Label htmlFor="own-gym">Gimnasio</Label>
        <select id="own-gym" name="gymId" required className={select}>
          {gyms.map((gym) => (
            <option key={gym.gym_id} value={gym.gym_id}>
              {gym.name}
            </option>
          ))}
        </select>
      </div>
      <Feedback state={state} />
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? 'Sumando…' : 'Sumar a la cadena'}
      </Button>
    </form>
  );
}

export function InviteGymForm({ chainId }: { chainId: string }) {
  const [state, action, pending] = useActionState(inviteGymAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="chainId" value={chainId} />
      <div className="grid gap-1.5">
        <Label htmlFor="gym-handle">@usuario del gimnasio</Label>
        <Input
          id="gym-handle"
          name="slug"
          required
          maxLength={41}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="@iron-norte"
        />
        <span className="text-xs text-muted-foreground">
          Lo ve su dueño en su panel. Tiene que estar en un plan pago.
        </span>
      </div>
      <Feedback state={state} />
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? 'Invitando…' : 'Invitar'}
      </Button>
    </form>
  );
}

/** Anula una invitación pendiente: de una persona (staff) o de un gimnasio (gym). `label` nombra a quién. */
export function CancelInviteForm({
  kind,
  inviteId,
  label,
}: {
  kind: 'staff' | 'gym';
  inviteId: string;
  label: string;
}) {
  const [state, action, pending] = useActionState(
    kind === 'staff' ? revokeChainStaffInviteAction : cancelChainGymInviteAction,
    initial,
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="inviteId" value={inviteId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending || state.ok} className="min-h-11 md:min-h-8">
        {pending ? 'Anulando…' : 'Anular'}
        <span className="sr-only"> la invitación de {label}</span>
      </Button>
      <Feedback state={state} />
    </form>
  );
}

/** Quitar pide un segundo paso: el botón de confirmar aparece al abrir. */
export function RemoveGymForm({ chainId, gymId, gymName }: { chainId: string; gymId: string; gymName: string }) {
  const [state, action, pending] = useActionState(removeGymAction, initial);
  return (
    <details className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-full border px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 [&::-webkit-details-marker]:hidden">
        Quitar<span className="sr-only"> {gymName}</span>
      </summary>
      <form action={action} className="mt-2 grid gap-2 text-sm">
        <input type="hidden" name="chainId" value={chainId} />
        <input type="hidden" name="gymId" value={gymId} />
        <p>La cadena deja de ver sus números. Los datos del gimnasio no se tocan.</p>
        <Button type="submit" variant="outline" disabled={pending} className="w-fit text-destructive">
          {pending ? 'Quitando…' : `Sí, quitar ${gymName}`}
        </Button>
        <Feedback state={state} />
      </form>
    </details>
  );
}

/** Rol y acceso por sede: todos los gimnasios o algunos. idPrefix separa los campos de cada fila. */
function AccessFields({
  idPrefix,
  gyms,
  role,
  allGyms,
  gymIds,
}: {
  idPrefix: string;
  gyms: GymOption[];
  role: string;
  allGyms: boolean;
  gymIds: string[];
}) {
  const [all, setAll] = useState(allGyms);
  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-role`}>Rol</Label>
        <select id={`${idPrefix}-role`} name="role" defaultValue={role} className={select}>
          <option value="owner">Dueño de la cadena: ve todo, invita gimnasios y pasa socios</option>
          <option value="supervisor">Supervisor: ve los números sin plata</option>
        </select>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Gimnasios que ve</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="access"
            value="all"
            checked={all}
            onChange={() => setAll(true)}
            className="size-5 accent-primary"
          />
          Todos, también los que se sumen después
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="access"
            value="some"
            checked={!all}
            onChange={() => setAll(false)}
            className="size-5 accent-primary"
          />
          Algunos
        </label>
        {!all && (
          <ul className="grid gap-1 pl-7">
            {gyms.map((gym) => (
              <li key={gym.gym_id}>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="gymIds"
                    value={gym.gym_id}
                    defaultChecked={gymIds.includes(gym.gym_id)}
                    className="size-4 accent-primary"
                  />
                  {gym.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </>
  );
}

export function InviteChainStaffForm({ chainId, gyms }: { chainId: string; gyms: GymOption[] }) {
  const [state, action, pending] = useActionState(inviteChainStaffAction, initial);
  const ref = useRef<HTMLFormElement>(null);
  // reset() no toca el estado de AccessFields («Todos»/«Algunos»): se vuelve a montar con otra key.
  const [resets, setResets] = useState(0);
  // Se vacía solo si la invitación salió: con error queda lo elegido para corregir.
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  return (
    <form
      ref={ref}
      action={action}
      onSubmit={keepFormValues(action)}
      onReset={() => setResets((n) => n + 1)}
      className="grid max-w-md gap-3"
    >
      <input type="hidden" name="chainId" value={chainId} />
      <div className="grid gap-1.5">
        <Label htmlFor="chain-invite-email">Email de la persona</Label>
        <Input id="chain-invite-email" name="email" type="email" required autoComplete="off" inputMode="email" />
      </div>
      <AccessFields key={resets} idPrefix="invite" gyms={gyms} role="supervisor" allGyms gymIds={[]} />
      <Feedback state={state} />
      {state.invitePath && (
        <div className="rounded-lg border p-3 text-sm">
          <p className="text-xs text-muted-foreground">
            No hay proveedor de email configurado. Copiá este link y mandáselo (para {state.inviteEmail}):
          </p>
          <code className="mt-1 block break-all font-mono text-xs">{state.invitePath}</code>
        </div>
      )}
      {state.ok && !state.invitePath && (
        <p role="status" className="text-sm text-success">
          Invitación enviada. Vence en 7 días.
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? 'Invitando…' : 'Invitar'}
      </Button>
    </form>
  );
}

export function ChainStaffRow({
  chainId,
  userId,
  gyms,
  role,
  allGyms,
  gymIds,
}: {
  chainId: string;
  userId: string;
  gyms: GymOption[];
  role: string;
  allGyms: boolean;
  gymIds: string[];
}) {
  const [accessState, accessAction, accessPending] = useActionState(setChainStaffAccessAction, initial);
  const [revokeState, revokeAction, revokePending] = useActionState(revokeChainStaffAction, initial);
  return (
    <div className="grid gap-3">
      <form action={accessAction} onSubmit={keepFormValues(accessAction)} className="grid max-w-md gap-3">
        <input type="hidden" name="chainId" value={chainId} />
        <input type="hidden" name="userId" value={userId} />
        <AccessFields idPrefix={userId} gyms={gyms} role={role} allGyms={allGyms} gymIds={gymIds} />
        <Feedback state={accessState} />
        <Button type="submit" variant="outline" disabled={accessPending} className="w-fit">
          Guardar acceso
        </Button>
      </form>
      <form action={revokeAction}>
        <input type="hidden" name="chainId" value={chainId} />
        <input type="hidden" name="userId" value={userId} />
        <Button type="submit" variant="outline" disabled={revokePending} className="w-fit text-destructive">
          Quitar de la cadena
        </Button>
        <Feedback state={revokeState} />
      </form>
    </div>
  );
}

export function RenameChainForm({ chainId, name }: { chainId: string; name: string }) {
  const [state, action, pending] = useActionState(renameChainAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="chainId" value={chainId} />
      <div className="grid gap-1.5">
        <Label htmlFor="chain-rename">Nombre</Label>
        <Input id="chain-rename" name="name" required maxLength={80} defaultValue={name} />
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="w-fit">
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}

export function CloseChainForm({ chainId, name }: { chainId: string; name: string }) {
  const [state, action, pending] = useActionState(closeChainAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-md gap-3">
      <input type="hidden" name="chainId" value={chainId} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" className="mt-0.5 size-4 shrink-0 accent-primary" />
        Quiero cerrar {name}. Todos los gimnasios quedan libres y nadie pierde datos, pero la cadena no se puede volver
        a abrir.
      </label>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending} className="w-fit text-destructive">
        {pending ? 'Cerrando…' : 'Cerrar la cadena'}
      </Button>
    </form>
  );
}
