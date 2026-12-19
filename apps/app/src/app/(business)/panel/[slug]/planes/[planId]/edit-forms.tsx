'use client';

import { useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import { editPlanAction, setPlanPriceAction, type PlanState } from '@/server/actions/plans';

const initial: PlanState = {};

type Plan = { id: string; name: string; description: string; periodUnit: string; periodCount: number };

export function EditPlanForm({
  gymId,
  slug,
  plan,
  inUse,
}: {
  gymId: string;
  slug: string;
  plan: Plan;
  inUse: boolean;
}) {
  const [state, action, pending] = useActionState(editPlanAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-4">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="planId" value={plan.id} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1.5">
        <Label htmlFor="plan-name">Nombre</Label>
        <Input id="plan-name" name="name" required maxLength={80} defaultValue={plan.name} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="plan-description">Descripción (opcional)</Label>
        <textarea
          id="plan-description"
          name="description"
          maxLength={500}
          rows={2}
          defaultValue={plan.description}
          className="rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <fieldset className="grid gap-1.5" aria-describedby={inUse ? 'period-locked' : undefined}>
        <legend className="mb-1.5 text-sm font-medium">Se cobra cada</legend>
        <div className="grid grid-cols-2 gap-3">
          <Input
            name="periodCount"
            type="number"
            min={1}
            max={365}
            required
            defaultValue={plan.periodCount}
            aria-label="Cantidad"
            disabled={inUse}
          />
          <select
            name="periodUnit"
            defaultValue={plan.periodUnit}
            aria-label="Período"
            disabled={inUse}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="month">Meses</option>
            <option value="week">Semanas</option>
            <option value="day">Días</option>
          </select>
        </div>
        {/* Deshabilitados no viajan en el formulario: se mandan los actuales para que la base no vea un cambio. */}
        {inUse && (
          <>
            <input type="hidden" name="periodCount" value={plan.periodCount} />
            <input type="hidden" name="periodUnit" value={plan.periodUnit} />
            <p id="period-locked" className="text-xs text-muted-foreground">
              Tiene o tuvo socios, así que la duración no cambia. Para otra duración, creá un plan nuevo en Planes,
              pasale los socios y desactivá este.
            </p>
          </>
        )}
      </fieldset>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && !pending && (
        <p role="status" className="text-sm text-success">
          Guardamos los cambios.
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? 'Guardando…' : 'Guardar cambios'}
      </Button>
    </form>
  );
}

export function PlanPriceForm({
  gymId,
  slug,
  planId,
  changedToday,
  hasScheduled,
}: {
  gymId: string;
  slug: string;
  planId: string;
  changedToday: boolean;
  hasScheduled: boolean;
}) {
  const [state, action, pending] = useActionState(setPlanPriceAction, initial);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1.5">
        <Label htmlFor="plan-amount">Precio nuevo desde hoy</Label>
        <Input
          id="plan-amount"
          name="amount"
          required
          inputMode="decimal"
          placeholder="15.000"
          // El aviso del aumento programado (en la página) también se lee al entrar al campo.
          aria-describedby={
            [hasScheduled && 'price-scheduled', changedToday && 'price-today'].filter(Boolean).join(' ') || undefined
          }
          className="max-w-48"
        />
        {changedToday && (
          <p id="price-today" className="text-xs text-muted-foreground">
            Hoy ya tiene un precio nuevo cargado. Un precio por día: si te equivocaste, cambialo mañana.
          </p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && !pending && (
        <p role="status" className="text-sm text-success">
          Listo: el precio nuevo rige desde hoy.
        </p>
      )}
      <Button type="submit" variant="outline" disabled={pending} className="w-fit">
        {pending ? 'Guardando…' : 'Cambiar precio'}
      </Button>
    </form>
  );
}
