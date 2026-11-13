'use client';

import { useActionState } from 'react';
import { cn } from '@gymbros/ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { gymAction, type GymActionState } from '@/server/actions/gyms';

const initial: GymActionState = {};

const field =
  'h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none transition-shadow focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelText = 'text-sm font-semibold';

function Form({
  tipo,
  gymId,
  label,
  title,
  hint,
  danger = false,
  children,
}: {
  tipo: 'plan' | 'prueba' | 'precio' | 'estado' | 'beta';
  gymId: string;
  label: string;
  title: string;
  hint: string;
  danger?: boolean;
  children: React.ReactNode;
}) {
  const [state, action, pending] = useActionState(gymAction, initial);
  return (
    <form
      action={action}
      className={cn(
        'grid content-start gap-4 rounded-2xl border bg-background/60 p-4',
        danger && 'border-destructive/40 bg-destructive/5',
      )}
    >
      <input type="hidden" name="tipo" value={tipo} />
      <input type="hidden" name="gymId" value={gymId} />
      <div className="grid gap-1">
        <h3 className="flex items-center gap-1.5 font-bold">
          {danger && <DangerIcon className="size-4 text-destructive" />}
          {title}
        </h3>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
      <label className="grid gap-1.5">
        <span className={labelText}>Motivo</span>
        <textarea name="motivo" required minLength={5} maxLength={500} rows={2} className={cn(field, 'h-auto py-2')} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1.5">
          <span className={labelText}>Código de tu app</span>
          <input
            name="codigo"
            required
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoComplete="one-time-code"
            className={cn(field, 'w-36 font-semibold tracking-[0.3em] tabular-nums')}
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="h-10 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {pending ? 'Guardando…' : label}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm font-medium text-destructive">
          <DangerIcon className="mt-px size-4" />
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex items-start gap-1.5 text-sm font-semibold text-success">
          <OkIcon className="mt-px size-4" />
          {state.ok}
        </p>
      )}
    </form>
  );
}

/** Acciones de T41. Cada una pide motivo y un código TOTP nuevo. */
export function GymActions({
  gymId,
  plans,
  planCode,
  status,
  trialing,
  earlyAccess,
}: {
  gymId: string;
  plans: { code: string; name: string }[];
  planCode: string;
  status: string;
  trialing: boolean;
  earlyAccess: boolean;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Form
        tipo="plan"
        gymId={gymId}
        label="Cambiar plan"
        title="Plan"
        hint="Cambia el plan que le cobramos y su límite de socios."
      >
        <label className="grid gap-1.5">
          <span className={labelText}>Plan</span>
          <select name="plan" required defaultValue={planCode} className={field}>
            {plans.map((plan) => (
              <option key={plan.code} value={plan.code}>
                {plan.name}
              </option>
            ))}
          </select>
        </label>
      </Form>

      {/* La base solo extiende pruebas en curso (NOT_IN_TRIAL). */}
      {trialing && (
        <Form
          tipo="prueba"
          gymId={gymId}
          label="Extender prueba"
          title="Prueba gratis"
          hint="Corre la fecha de fin de la prueba que está en curso."
        >
          <label className="grid gap-1.5">
            <span className={labelText}>Hasta</span>
            <input type="date" name="fecha" required className={field} />
          </label>
        </Form>
      )}

      <Form
        tipo="precio"
        gymId={gymId}
        label="Guardar precio especial"
        title="Precio especial"
        hint="Reemplaza el precio del plan para este gimnasio."
      >
        <label className="grid gap-1.5">
          <span className={labelText}>Precio por mes (vacío = quitarlo)</span>
          <input name="precio" inputMode="decimal" className={field} />
        </label>
      </Form>

      {/* El grupo beta solo vale en Max (la base lo guarda igual si baja de plan). */}
      {planCode === 'max' && (
        <Form
          tipo="beta"
          gymId={gymId}
          label="Guardar grupo beta"
          title="Grupo beta"
          hint="Las funciones en beta se ven solo en los gimnasios Max de este grupo."
        >
          <label className="flex items-center gap-2.5 text-sm font-semibold">
            <input type="checkbox" name="beta" defaultChecked={earlyAccess} className="size-4 accent-brand" />
            En el grupo de acceso anticipado
          </label>
        </Form>
      )}

      <Form
        tipo="estado"
        gymId={gymId}
        label="Cambiar estado"
        title="Estado del gimnasio"
        hint="Suspendido o cerrado, el gimnasio deja de poder cargar datos."
        danger
      >
        <label className="grid gap-1.5">
          <span className={labelText}>Estado</span>
          <select name="estado" defaultValue={status} className={field}>
            <option value="active">Activo</option>
            <option value="suspended">Suspendido</option>
            <option value="closed">Cerrado</option>
          </select>
        </label>
      </Form>
    </div>
  );
}
