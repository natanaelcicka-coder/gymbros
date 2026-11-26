'use client';

import { useActionState, useId } from 'react';
import { Button, Input } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { useFormAction } from '@/lib/use-form-action';
import { closeGrantAction, openGrantAction, revealPhoneAction, type GrantState } from '@/server/actions/emergency';

const initial: GrantState = {};
const label = 'grid content-start gap-1.5 text-sm font-semibold';
const field = 'h-10 rounded-xl bg-card font-normal';
const select =
  'h-10 w-full rounded-xl border border-input bg-card px-3 text-base font-normal shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring md:text-sm';
const helper = 'text-xs font-normal text-muted-foreground';

/** Con gymId (ficha del gimnasio) el email es opcional; sin gymId el acceso es por persona. */
export function OpenGrant({ gymId }: { gymId?: string }) {
  const [state, form, pending] = useFormAction(openGrantAction, initial);
  const helpId = useId();
  return (
    <form {...form} className="grid gap-4 md:grid-cols-4">
      {gymId && <input type="hidden" name="gymId" value={gymId} />}
      <label className={`${label} md:col-span-4`}>
        {gymId ? 'Email del usuario (opcional, si el acceso es también por persona)' : 'Email del usuario'}
        <Input name="email" type="email" required={!gymId} autoComplete="off" className={field} />
      </label>
      <label className={`${label} md:col-span-2`}>
        Minutos (máx. 60)
        <Input name="minutes" type="number" min={1} max={60} defaultValue={15} required className={field} />
      </label>
      <label className={`${label} md:col-span-2`}>
        Código de tu app
        <Input
          name="codigo"
          required
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="one-time-code"
          className={`${field} w-36 font-semibold tracking-[0.3em] tabular-nums`}
        />
      </label>
      <div className="grid gap-1.5 md:col-span-4">
        <label className={label}>
          Motivo (mínimo 10 caracteres)
          <Input
            name="reason"
            required
            minLength={10}
            maxLength={500}
            aria-describedby={helpId}
            className={field}
          />
        </label>
        <p id={helpId} className={helper}>
          Queda en la auditoría junto con tu nombre. Escribí para qué lo necesitás.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 md:col-span-4">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">
          {pending ? 'Abriendo…' : 'Abrir acceso'}
        </Button>
      </div>
      {state.error && (
        <Notice tone="danger" className="md:col-span-4">
          {state.error}
        </Notice>
      )}
      {state.ok && (
        <Notice tone="success" className="md:col-span-4">
          {state.ok}
        </Notice>
      )}
    </form>
  );
}

export function CloseGrant({ grantId }: { grantId: string }) {
  const [state, action, pending] = useActionState(closeGrantAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="grantId" value={grantId} />
      <Button type="submit" variant="outline" disabled={pending} className="rounded-full bg-card">
        {pending ? 'Cerrando…' : 'Cerrar ahora'}
      </Button>
      {state.error && (
        <span role="alert" className="text-xs text-destructive">
          {state.error}
        </span>
      )}
    </form>
  );
}

export function RevealPhone({ grants }: { grants: { id: string; gym_name: string | null; reason: string }[] }) {
  // Sin reset: si el email no existe, el acceso elegido y el email quedan como estaban.
  const [state, form, pending] = useFormAction(revealPhoneAction, initial);
  return (
    <form {...form} className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <label className={label}>
        Acceso vigente
        <select name="grantId" required className={select}>
          {grants.map((grant) => (
            <option key={grant.id} value={grant.id}>
              {/* El motivo distingue dos accesos por persona: los dos decían "usuario". */}
              {grant.gym_name ?? 'Usuario'} · {grant.reason.length > 40 ? `${grant.reason.slice(0, 40)}…` : grant.reason}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Email del usuario
        <Input name="email" type="email" required autoComplete="off" className={field} />
      </label>
      <Button type="submit" disabled={pending} className="h-10 rounded-full px-5">
        {pending ? 'Buscando…' : 'Ver teléfono'}
      </Button>
      {state.error && (
        <Notice tone="danger" className="md:col-span-3">
          {state.error}
        </Notice>
      )}
      {state.phone && (
        <p className="grid gap-1 rounded-2xl border border-brand bg-accent p-4 text-sm md:col-span-3">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">Teléfono:</span>{' '}
          <span className="font-mono text-2xl font-black tracking-tight">{state.phone}</span>
        </p>
      )}
    </form>
  );
}
