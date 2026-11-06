'use client';

import { useActionState } from 'react';
import { gymAction, type GymActionState } from '@/server/actions/gyms';

const initial: GymActionState = {};

function Form({
  tipo,
  gymId,
  label,
  children,
}: {
  tipo: 'plan' | 'prueba' | 'precio' | 'estado';
  gymId: string;
  label: string;
  children: React.ReactNode;
}) {
  const [state, action, pending] = useActionState(gymAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3">
      <input type="hidden" name="tipo" value={tipo} />
      <input type="hidden" name="gymId" value={gymId} />
      {children}
      <label className="grid gap-1 text-sm">
        Motivo
        <textarea
          name="motivo"
          required
          minLength={5}
          maxLength={500}
          rows={2}
          className="rounded-md border px-2 py-1 text-sm"
        />
      </label>
      <label className="grid gap-1 text-sm">
        Código de tu app
        <input
          name="codigo"
          required
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="one-time-code"
          className="h-8 w-32 rounded-md border px-2 text-sm"
        />
      </label>
      <button type="submit" disabled={pending} className="h-8 w-fit rounded-md border px-3 text-sm">
        {pending ? 'Guardando…' : label}
      </button>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p className="text-sm text-success">{state.ok}</p>}
    </form>
  );
}

/** Acciones de T41. Cada una pide motivo y un código TOTP nuevo. */
export function GymActions({
  gymId,
  plans,
  status,
}: {
  gymId: string;
  plans: { code: string; name: string }[];
  status: string;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Form tipo="plan" gymId={gymId} label="Cambiar plan">
        <label className="grid gap-1 text-sm">
          Plan
          <select name="plan" required className="h-8 rounded-md border px-2 text-sm">
            {plans.map((plan) => (
              <option key={plan.code} value={plan.code}>
                {plan.name}
              </option>
            ))}
          </select>
        </label>
      </Form>

      <Form tipo="prueba" gymId={gymId} label="Extender prueba">
        <label className="grid gap-1 text-sm">
          Hasta
          <input type="date" name="fecha" required className="h-8 rounded-md border px-2 text-sm" />
        </label>
      </Form>

      <Form tipo="precio" gymId={gymId} label="Guardar precio especial">
        <label className="grid gap-1 text-sm">
          Precio por mes (vacío = quitarlo)
          <input name="precio" inputMode="decimal" className="h-8 rounded-md border px-2 text-sm" />
        </label>
      </Form>

      <Form tipo="estado" gymId={gymId} label="Cambiar estado">
        <label className="grid gap-1 text-sm">
          Estado
          <select name="estado" defaultValue={status} className="h-8 rounded-md border px-2 text-sm">
            <option value="active">Activo</option>
            <option value="suspended">Suspendido</option>
            <option value="closed">Cerrado</option>
          </select>
        </label>
      </Form>
    </div>
  );
}
