'use client';

import { useActionState } from 'react';
import { setPlatformStaffAction, type StaffState } from '@/server/actions/team';

const initial: StaffState = {};

export function PlatformStaffForm() {
  const [state, action, pending] = useActionState(setPlatformStaffAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <label className="grid gap-1.5 text-sm">
        UUID del usuario
        <input name="userId" required className="h-9 rounded-md border px-3 font-mono text-xs" />
      </label>
      <label className="grid gap-1.5 text-sm">
        Rol
        <select name="role" defaultValue="support" className="h-9 rounded-md border px-3 text-sm">
          <option value="superadmin">Superadmin</option>
          <option value="support">Soporte</option>
          <option value="finance">Facturación</option>
          <option value="readonly">Solo lectura</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked className="size-4" />
        Activo
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-success">Guardado.</p>}
      <button type="submit" disabled={pending} className="h-9 w-fit rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : 'Guardar acceso'}
      </button>
    </form>
  );
}
