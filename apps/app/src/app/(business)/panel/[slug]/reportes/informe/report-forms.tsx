'use client';

import { useActionState } from 'react';
import { Button, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import {
  saveReportFrequencyAction,
  saveReportSubscriptionAction,
  type OwnerReportState,
} from '@/server/actions/owner-report';

const initial: OwnerReportState = {};

function Feedback({ state }: { state: OwnerReportState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="text-sm text-success">
        Guardado.
      </p>
    );
  }
  return null;
}

/** Frecuencia del gimnasio: vale para todos los dueños. */
export function FrequencyForm({ gymId, frequency }: { gymId: string; frequency: string }) {
  const [state, action, pending] = useActionState(saveReportFrequencyAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-sm gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <div className="grid gap-1.5">
        <Label htmlFor="report-frequency">Frecuencia</Label>
        <select
          id="report-frequency"
          name="frequency"
          defaultValue={frequency}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="weekly">Semanal, los lunes</option>
          <option value="monthly">Mensual, el día 1</option>
          <option value="off">No enviar</option>
        </select>
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar frecuencia'}
      </Button>
    </form>
  );
}

/** Suscripción personal: cada dueño elige si lo recibe. */
export function SubscriptionForm({ gymId, enabled }: { gymId: string; enabled: boolean }) {
  const [state, action, pending] = useActionState(saveReportSubscriptionAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-2">
      <input type="hidden" name="gymId" value={gymId} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4" />
        Recibirlo en mi email
      </label>
      <p className="text-sm text-muted-foreground">
        Cada dueño elige si lo recibe. Si apagaste los avisos por email en tu perfil, no te llega.
      </p>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}
