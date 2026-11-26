'use client';

import { startTransition, useActionState, type FormEvent } from 'react';
import {
  createPlanAction,
  previewIncreaseAction,
  scheduleIncreaseAction,
  type PlanState,
} from '@/server/actions/plans';

const initial: PlanState = {};

// React resetea un <form action> al terminar, también con error: las casillas y los selects volvían a su valor inicial
// y el reintento mandaba otra cosa. Mismo patrón que payment-form.tsx.
const keepFields = (action: (formData: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  startTransition(() => action(formData));
};

export function CreatePlanForm({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, action, pending] = useActionState(createPlanAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <label className="grid gap-1.5 text-sm">
        Nombre del plan
        <input name="name" required maxLength={80} className="h-9 rounded-md border px-3" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1.5 text-sm">
          Período
          <select name="periodUnit" defaultValue="month" className="h-9 rounded-md border px-3">
            <option value="month">Meses</option>
            <option value="week">Semanas</option>
            <option value="day">Días</option>
          </select>
        </label>
        <label className="grid gap-1.5 text-sm">
          Cantidad
          <input
            name="periodCount"
            type="number"
            min={1}
            max={365}
            defaultValue={1}
            className="h-9 rounded-md border px-3"
          />
        </label>
      </div>
      <label className="grid gap-1.5 text-sm">
        Vencimiento
        <select name="anchor" defaultValue="start_date" className="h-9 rounded-md border px-3">
          <option value="start_date">Según la fecha de alta</option>
          <option value="fixed_day">Día fijo del mes</option>
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        Día fijo (1 a 28, solo si elegiste día fijo)
        <input name="fixedDay" type="number" min={1} max={28} className="h-9 rounded-md border px-3" />
      </label>
      <label className="grid gap-1.5 text-sm">
        Precio
        <input name="amount" required inputMode="decimal" placeholder="15.000" className="h-9 rounded-md border px-3" />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && <p className="text-sm text-success">Plan creado.</p>}
      <button
        type="submit"
        disabled={pending}
        className="h-9 w-fit rounded-md bg-primary px-4 text-sm text-primary-foreground"
      >
        {pending ? 'Creando…' : 'Crear plan'}
      </button>
    </form>
  );
}

export function IncreaseForm({
  gymId,
  slug,
  plans,
  today,
}: {
  gymId: string;
  slug: string;
  plans: { id: string; name: string }[];
  today: string;
}) {
  const [previewState, previewAction, previewing] = useActionState(previewIncreaseAction, initial);
  const [saveState, saveAction, saving] = useActionState(scheduleIncreaseAction, initial);

  return (
    <div className="grid gap-4">
      <form action={previewAction} onSubmit={keepFields(previewAction)} className="grid max-w-md gap-3">
        <input type="hidden" name="gymId" value={gymId} />
        <fieldset className="grid gap-1">
          <legend className="text-sm font-medium">Planes</legend>
          {plans.map((plan) => (
            <label key={plan.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="planIds" value={plan.id} className="size-4" />
              {plan.name}
            </label>
          ))}
        </fieldset>
        {/* w-full min-w-0: el input tiene ancho propio y se metía debajo del select de al lado. */}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1.5 text-sm">
            Aumento %
            <input
              name="percent"
              defaultValue="8"
              inputMode="decimal"
              className="h-9 w-full min-w-0 rounded-md border px-3"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            Redondear a
            <select name="roundTo" defaultValue="100" className="h-9 w-full min-w-0 rounded-md border px-3">
              <option value="1">Sin redondeo</option>
              <option value="10">10</option>
              <option value="100">100</option>
              <option value="500">500</option>
              <option value="1000">1000</option>
            </select>
          </label>
          <label className="grid gap-1.5 text-sm">
            Desde
            <input
              name="validFrom"
              type="date"
              min={today}
              required
              className="h-9 w-full min-w-0 rounded-md border px-3"
            />
          </label>
        </div>
        {previewState.error && (
          <p role="alert" className="text-sm text-destructive">
            {previewState.error}
          </p>
        )}
        <button type="submit" disabled={previewing} className="h-9 w-fit rounded-md border px-3 text-sm">
          {previewing ? 'Calculando…' : 'Ver la vista previa'}
        </button>
      </form>

      {previewState.preview && previewState.preview.length > 0 && (
        <form action={saveAction} onSubmit={keepFields(saveAction)} className="grid gap-2">
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          {/* Se confirma lo mismo que se previsualizó, aunque después cambien los campos de arriba. */}
          <input type="hidden" name="percent" value={previewState.params?.percent ?? ''} />
          <input type="hidden" name="roundTo" value={previewState.params?.roundTo ?? ''} />
          <input type="hidden" name="validFrom" value={previewState.params?.validFrom ?? ''} />
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">Plan</th>
                <th className="p-2">Antes</th>
                <th className="p-2">Después</th>
              </tr>
            </thead>
            <tbody>
              {previewState.preview.map((row) => (
                <tr key={row.plan_id} className="border-b">
                  <td className="p-2">
                    {row.plan_name}
                    <input type="hidden" name="planIds" value={row.plan_id} />
                  </td>
                  <td className="p-2">{row.old_amount}</td>
                  <td className="p-2">{row.new_amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="notify" defaultChecked className="size-4" />
            Avisar a los socios con plan activo
          </label>
          {saveState.error && (
            <p role="alert" className="text-sm text-destructive">
              {saveState.error}
            </p>
          )}
          {saveState.ok && <p className="text-sm text-success">Aumento programado.</p>}
          <button
            type="submit"
            disabled={saving}
            className="h-9 w-fit rounded-md bg-primary px-4 text-sm text-primary-foreground"
          >
            {saving ? 'Programando…' : 'Confirmar el aumento'}
          </button>
        </form>
      )}
    </div>
  );
}
