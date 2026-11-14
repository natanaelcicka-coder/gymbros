'use client';

import { useActionState } from 'react';
import { Button, Input } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { PasskeyConfirm } from '@/components/passkey-confirm';
import { OkIcon } from '@/components/status-icons';
import { setPlatformStaffAction, type StaffState } from '@/server/actions/team';

const initial: StaffState = {};

export function PlatformStaffForm() {
  const [state, action, pending] = useActionState(setPlatformStaffAction, initial);
  return (
    <form action={action} className="grid gap-4">
      <label className="grid gap-1.5 text-sm font-semibold">
        UUID del usuario
        <Input
          name="userId"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="00000000-0000-0000-0000-000000000000"
          className="h-10 rounded-xl bg-card font-mono text-xs font-normal md:text-xs"
        />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        Rol
        <select
          name="role"
          defaultValue="support"
          className="h-10 rounded-xl border border-input bg-card px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <option value="superadmin">Superadmin</option>
          <option value="support">Soporte</option>
          <option value="finance">Finanzas</option>
          <option value="readonly">Solo lectura</option>
        </select>
      </label>
      <div className="grid gap-1 rounded-2xl bg-muted px-3.5 py-3">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="active" defaultChecked className="size-4 accent-primary" />
          Activo
        </label>
        <p className="pl-6 text-xs text-muted-foreground">
          Destildalo para quitarle el acceso sin borrarla de la lista.
        </p>
      </div>
      <label className="grid gap-1.5 text-sm font-semibold">
        Código de tu app
        <Input
          name="codigo"
          required
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="one-time-code"
          className="h-10 w-36 rounded-xl bg-card font-semibold tracking-[0.3em] tabular-nums"
        />
      </label>
      <PasskeyConfirm />
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-semibold">
          <OkIcon className="size-4 text-success" />
          Guardado.
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-10 w-fit rounded-full px-5 font-semibold">
        {pending ? 'Guardando…' : 'Guardar acceso'}
      </Button>
    </form>
  );
}
