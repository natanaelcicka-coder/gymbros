'use client';

import { useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { saveCashAlertSettingsAction, type CashAlertState } from '@/server/actions/cash-alerts';

const initial: CashAlertState = {};

export type Thresholds = { void_count: number; void_days: number; discount_percent: number; late_days: number };

/** Umbrales del dueño: mismos rangos que gym_cash_alert_settings. */
export function ThresholdsForm({ gymId, values }: { gymId: string; values: Thresholds }) {
  const [state, action, pending] = useActionState(saveCashAlertSettingsAction, initial);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="gymId" value={gymId} />
      <div className="grid gap-1.5">
        <Label htmlFor="voidCount">Anulaciones de una misma persona</Label>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Input
            id="voidCount"
            name="voidCount"
            type="number"
            min={2}
            max={50}
            required
            defaultValue={values.void_count}
            className="w-20"
          />
          <span>en</span>
          <Input
            id="voidDays"
            name="voidDays"
            type="number"
            min={1}
            max={60}
            required
            defaultValue={values.void_days}
            aria-label="Días en los que se cuentan las anulaciones"
            className="w-20"
          />
          <span>días</span>
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="discountPercent">Descuentos de más del (%)</Label>
        <Input
          id="discountPercent"
          name="discountPercent"
          type="number"
          min={1}
          max={99}
          required
          defaultValue={values.discount_percent}
          className="w-20"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="lateDays">Anulaciones hechas más de</Label>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Input
            id="lateDays"
            name="lateDays"
            type="number"
            min={1}
            max={365}
            required
            defaultValue={values.late_days}
            className="w-20"
          />
          <span>días después del cobro</span>
        </div>
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : state.ok ? (
        <p role="status" className="text-sm text-success">
          Guardado.
        </p>
      ) : null}
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar umbrales'}
      </Button>
    </form>
  );
}
