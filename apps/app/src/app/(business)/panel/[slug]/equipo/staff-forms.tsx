'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import {
  changeRoleAction,
  inviteStaffAction,
  revokeInviteAction,
  revokeStaffAction,
  type StaffState,
} from '@/server/actions/staff';

const initial: StaffState = {};

const ROLES = [
  { value: 'reception', label: 'Recepción' },
  { value: 'trainer', label: 'Entrenador' },
  { value: 'owner', label: 'Dueño' },
];

function Feedback({ state }: { state: StaffState }) {
  return state.error ? (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  ) : null;
}

/** limitText: al tope del plan va el aviso en lugar del formulario (el link de una invitación recién hecha se sigue viendo). */
export function InviteStaffForm({ gymId, slug, limitText }: { gymId: string; slug: string; limitText: string | null }) {
  const [state, action, pending] = useActionState(inviteStaffAction, initial);
  const ref = useRef<HTMLFormElement>(null);
  // Se vacía solo si la invitación salió: con error queda lo cargado para corregir.
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  if (limitText && !state.invitePath) {
    return (
      <div className="grid max-w-md gap-2 rounded-lg border p-3 text-sm">
        {state.ok && (
          <p role="status" className="text-success">
            Invitación enviada.
          </p>
        )}
        <p>{limitText}</p>
        <Button asChild variant="outline" size="sm" className="w-fit">
          <Link href={`/panel/${slug}/plan-gymbros`}>Ver planes</Link>
        </Button>
      </div>
    );
  }
  return (
    <form ref={ref} action={action} onSubmit={keepFormValues(action)} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1.5">
        <Label htmlFor="invite-email">Email de la persona</Label>
        <Input id="invite-email" name="email" type="email" required autoComplete="off" inputMode="email" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="invite-role">Rol</Label>
        <select
          id="invite-role"
          name="role"
          defaultValue="reception"
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          {ROLES.map((role) => (
            <option key={role.value} value={role.value}>
              {role.label}
            </option>
          ))}
        </select>
      </div>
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
          Invitación enviada.
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'Invitando…' : 'Invitar'}
      </Button>
    </form>
  );
}

export function StaffRow({
  gymId,
  slug,
  staffId,
  name,
  role,
  isSelf,
}: {
  gymId: string;
  slug: string;
  staffId: string;
  name: string;
  role: string;
  isSelf: boolean;
}) {
  const [roleState, roleAction, rolePending] = useActionState(changeRoleAction, initial);
  const [revokeState, revokeAction, revokePending] = useActionState(revokeStaffAction, initial);

  return (
    <li className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{name}</span>
        {isSelf && <span className="text-xs text-muted-foreground">(vos)</span>}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <form action={roleAction} onSubmit={keepFormValues(roleAction)} className="flex items-end gap-2">
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="staffId" value={staffId} />
          <div className="grid gap-1.5">
            <Label htmlFor={`role-${staffId}`}>Rol</Label>
            <select
              id={`role-${staffId}`}
              name="role"
              defaultValue={role}
              className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            >
              {ROLES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="outline" disabled={rolePending}>
            Guardar
          </Button>
        </form>

        <form action={revokeAction}>
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="staffId" value={staffId} />
          <Button type="submit" variant="outline" disabled={revokePending}>
            Quitar acceso
          </Button>
        </form>
      </div>
      <Feedback state={roleState} />
      <Feedback state={revokeState} />
    </li>
  );
}

export function PendingInviteRow({
  gymId,
  slug,
  inviteId,
  hint,
  role,
}: {
  gymId: string;
  slug: string;
  inviteId: string;
  hint: string;
  role: string;
}) {
  const [state, action, pending] = useActionState(revokeInviteAction, initial);
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <span>{hint}</span>
      <span className="text-muted-foreground">· {ROLES.find((r) => r.value === role)?.label ?? role}</span>
      <span className="text-muted-foreground">· invitación pendiente</span>
      <form action={action} className="ml-auto">
        <input type="hidden" name="gymId" value={gymId} />
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="inviteId" value={inviteId} />
        <Button type="submit" variant="outline" disabled={pending}>
          Cancelar
        </Button>
      </form>
      <Feedback state={state} />
    </li>
  );
}
