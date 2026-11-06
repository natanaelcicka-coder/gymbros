'use client';

import { useActionState } from 'react';
import { closeGrantAction, openGrantAction, revealPhoneAction, type GrantState } from '@/server/actions/emergency';

const initial: GrantState = {};
const field = 'h-8 rounded-md border px-2 text-sm';

export function OpenGrant({ gyms }: { gyms: { gym_id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(openGrantAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
      <label className="grid gap-1 text-sm md:col-span-2">
        Gimnasio
        <select name="gymId" className={field}>
          <option value="">—</option>
          {gyms.map((gym) => (
            <option key={gym.gym_id} value={gym.gym_id}>
              {gym.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm md:col-span-2">
        Email del usuario (si el acceso es por persona)
        <input name="email" type="email" className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Alcance
        <select name="scope" className={field} defaultValue="contact">
          <option value="contact">Contacto (teléfono)</option>
          <option value="gym_detail">Ficha del gimnasio</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Minutos (máx. 60)
        <input name="minutes" type="number" min={1} max={60} defaultValue={15} required className={field} />
      </label>
      <label className="grid gap-1 text-sm md:col-span-2">
        Motivo (mínimo 10 caracteres)
        <input name="reason" required minLength={10} maxLength={500} className={field} />
      </label>
      <div className="flex items-end md:col-span-4">
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
          {pending ? 'Abriendo…' : 'Abrir acceso'}
        </button>
      </div>
      {state.error && <p className="text-sm text-destructive md:col-span-4">{state.error}</p>}
      {state.ok && <p className="text-sm text-success md:col-span-4">{state.ok}</p>}
    </form>
  );
}

export function CloseGrant({ grantId }: { grantId: string }) {
  const [state, action, pending] = useActionState(closeGrantAction, initial);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="grantId" value={grantId} />
      <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
        {pending ? 'Cerrando…' : 'Cerrar ahora'}
      </button>
      {state.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function RevealPhone({ grants }: { grants: { id: string; gym_name: string | null }[] }) {
  const [state, action, pending] = useActionState(revealPhoneAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3 md:grid-cols-3">
      <label className="grid gap-1 text-sm">
        Acceso vigente
        <select name="grantId" required className={field}>
          {grants.map((grant) => (
            <option key={grant.id} value={grant.id}>
              {grant.gym_name ?? 'usuario'}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Email del usuario
        <input name="email" type="email" required className={field} />
      </label>
      <div className="flex items-end">
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
          {pending ? 'Buscando…' : 'Ver teléfono'}
        </button>
      </div>
      {state.error && <p className="text-sm text-destructive md:col-span-3">{state.error}</p>}
      {state.phone && <p className="text-sm md:col-span-3">Teléfono: {state.phone}</p>}
    </form>
  );
}
