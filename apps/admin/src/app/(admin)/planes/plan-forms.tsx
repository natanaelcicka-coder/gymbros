'use client';

import { useActionState } from 'react';
import { FEATURE_LABELS, FEATURES } from '@/lib/plan-features';
import { saveFeaturesAction, savePlanAction, type PlanState } from '@/server/actions/plans';

const initial: PlanState = {};
const field = 'h-8 w-full rounded-md border px-2 text-sm';

export function PlanForm({
  plan,
}: {
  plan: {
    code: string;
    name: string;
    max_active_members: number | null;
    max_staff: number | null;
    max_branches: number | null;
    monthly_price: string;
  };
}) {
  const [state, action, pending] = useActionState(savePlanAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
      <input type="hidden" name="code" value={plan.code} />
      <span className="self-center font-medium md:col-span-6">{plan.name}</span>
      <label className="grid gap-1 text-sm">
        Socios
        <input name="maxMembers" type="number" min={1} defaultValue={plan.max_active_members ?? ''} className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Equipo
        <input name="maxStaff" type="number" min={1} defaultValue={plan.max_staff ?? ''} className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Sedes
        <input name="maxBranches" type="number" min={1} defaultValue={plan.max_branches ?? ''} className={field} />
      </label>
      <label className="grid gap-1 text-sm">
        Precio por mes
        <input name="price" inputMode="decimal" defaultValue={plan.monthly_price} className={field} />
      </label>
      <label className="grid gap-1 text-sm md:col-span-2">
        Motivo
        <input name="reason" required minLength={5} className={field} />
      </label>
      <div className="flex items-end md:col-span-6">
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
          {pending ? 'Guardando…' : 'Guardar plan'}
        </button>
      </div>
      {state.error && <p className="text-sm text-destructive md:col-span-6">{state.error}</p>}
      {state.ok && <p className="text-sm text-success md:col-span-6">{state.ok}</p>}
    </form>
  );
}

export function FeatureForm({ code, enabled }: { code: string; enabled: string[] }) {
  const [state, action, pending] = useActionState(saveFeaturesAction, initial);
  return (
    <form action={action} className="grid gap-2 rounded-lg border p-3">
      <input type="hidden" name="code" value={code} />
      <div className="grid gap-1 sm:grid-cols-2">
        {FEATURES.map((feature) => (
          <label key={feature} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="feature" value={feature} defaultChecked={enabled.includes(feature)} />
            {FEATURE_LABELS[feature]}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid flex-1 gap-1 text-sm">
          Motivo
          <input name="reason" required minLength={5} className={field} />
        </label>
        <button type="submit" disabled={pending} className="h-8 rounded-md border px-3 text-sm">
          {pending ? 'Guardando…' : 'Guardar funciones'}
        </button>
      </div>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {state.ok && <p className="text-sm text-success">{state.ok}</p>}
    </form>
  );
}
