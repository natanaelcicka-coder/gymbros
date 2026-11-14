'use client';

import { useActionState } from 'react';
import { cn } from '@gymbros/ui';
import { PasskeyConfirm } from '@/components/passkey-confirm';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { gymAction, type GymActionState } from '@/server/actions/gyms';

const initial: GymActionState = {};

const field =
  'h-10 w-full rounded-xl border bg-background px-3 text-sm outline-none transition-shadow focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelText = 'text-sm font-semibold';

type Tipo = 'plan' | 'prueba' | 'precio' | 'estado' | 'beta' | 'cortesia';

// Los mismos roles que exige cada RPC admin_*: nadie completa (y gasta un código en) algo que la base rechaza.
const ROLES: Record<Tipo, string[]> = {
  plan: ['superadmin', 'finance'],
  prueba: ['superadmin', 'finance', 'support'],
  precio: ['superadmin', 'finance'],
  cortesia: ['superadmin'],
  beta: ['superadmin', 'support'],
  estado: ['superadmin', 'support'],
};

function Form({
  tipo,
  gymId,
  label,
  title,
  hint,
  danger = false,
  noReason = false,
  children,
}: {
  tipo: Tipo;
  gymId: string;
  label: string;
  title: string;
  hint: string;
  danger?: boolean;
  noReason?: boolean;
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
      {!noReason && (
        <label className="grid gap-1.5">
          <span className={labelText}>Motivo</span>
          <textarea
            name="motivo"
            required
            minLength={5}
            maxLength={500}
            rows={2}
            className={cn(field, 'h-auto py-2')}
          />
        </label>
      )}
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
      <PasskeyConfirm />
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

/** Acciones de T41. Cada una pide motivo (la cortesía no) y un código TOTP nuevo; cada rol ve solo las que puede usar. */
export function GymActions({
  gymId,
  role,
  plans,
  planCode,
  status,
  trialing,
  earlyAccess,
  courtesyUntil,
  today,
}: {
  gymId: string;
  role: string;
  plans: { code: string; name: string }[];
  planCode: string;
  status: string;
  trialing: boolean;
  earlyAccess: boolean;
  /** Fecha de fin solo si la cortesía está vigente. */
  courtesyUntil: string | null;
  /** "Hoy" del gimnasio (aaaa-mm-dd): mínimo del campo de fecha. */
  today: string;
}) {
  const can = (tipo: Tipo) => ROLES[tipo].includes(role);
  return (
    // En pantallas muy anchas va en la columna del costado: una sola columna.
    <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1">
      {can('plan') && (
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
      )}

      {/* La base solo extiende pruebas en curso (NOT_IN_TRIAL). */}
      {trialing && can('prueba') && (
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

      {can('precio') && (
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
      )}

      {/* La base no la da en prueba ni suspendido (GYM_IN_TRIAL, GYM_NOT_WRITABLE); con una vigente se muestra igual para poder quitarla. */}
      {/* atajo: al quitarla en un gimnasio suspendido el formulario se va con su mensaje; el resultado se ve en la fila "Cortesía". */}
      {can('cortesia') && ((status === 'active' && !trialing) || courtesyUntil) && (
        <Form
          tipo="cortesia"
          gymId={gymId}
          label="Guardar cortesía"
          title="Cortesía"
          hint="Le regala el plan más completo hasta el final del día que elijas. Mientras dura no se le cobra nada; después sigue solo en su plan."
          noReason
        >
          <label className="grid gap-1.5">
            <span className={labelText}>Hasta (vacío = quitar la cortesía)</span>
            <input type="date" name="fecha" min={today} defaultValue={courtesyUntil ?? ''} className={field} />
          </label>
        </Form>
      )}

      {/* El grupo beta solo vale en Max (la base lo guarda igual si baja de plan). */}
      {planCode === 'max' && can('beta') && (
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

      {can('estado') && (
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
      )}
    </div>
  );
}
