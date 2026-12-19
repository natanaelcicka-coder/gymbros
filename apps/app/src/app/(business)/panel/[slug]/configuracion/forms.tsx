'use client';

import { useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { keepFormValues } from '@/components/keep-form-values';
import {
  createBranchAction,
  updateBranchAction,
  updateGymAction,
  updateGymSettingsAction,
  type GymFormState,
} from '@/server/actions/gyms';

const initial: GymFormState = {};

function Feedback({ state }: { state: GymFormState }) {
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

/** Un solo formulario por dato: el campo que no edita viaja oculto para no pisarlo. */
export function GymDataForm({
  gymId,
  slug,
  name,
  instructions,
  section,
}: {
  gymId: string;
  slug: string;
  name: string;
  instructions: string;
  section: 'name' | 'pagos';
}) {
  const [state, action, pending] = useActionState(updateGymAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />

      {section === 'name' ? (
        <>
          <input type="hidden" name="paymentInstructions" value={instructions} />
          <div className="grid gap-1.5">
            <Label htmlFor="gym-name">Nombre del gimnasio</Label>
            <Input id="gym-name" name="name" defaultValue={name} required maxLength={120} />
          </div>
        </>
      ) : (
        <>
          <input type="hidden" name="name" value={name} />
          <div className="grid gap-1.5">
            <Label htmlFor="gym-instructions">Cómo pagan tus socios</Label>
            <textarea
              id="gym-instructions"
              name="paymentInstructions"
              defaultValue={instructions}
              maxLength={500}
              rows={4}
              className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
              placeholder="Alias GYMNORTE.PAGOS · CBU 0000003100012345678901 · o en la recepción"
            />
            <p className="text-xs text-muted-foreground">Alias, CBU o link. Es lo que ve el socio en la app.</p>
          </div>
          {instructions && (
            <div className="rounded-lg border p-3 text-sm">
              <p className="mb-1 text-xs text-muted-foreground">Así lo ve el socio:</p>
              <p className="whitespace-pre-wrap">{instructions}</p>
            </div>
          )}
        </>
      )}

      <Feedback state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}

export function SettingsForm({
  gymId,
  slug,
  settings,
}: {
  gymId: string;
  slug: string;
  settings: {
    grace_days: number;
    due_soon_days: number;
    invoice_lead_days: number;
    late_fee_type: string;
    late_fee_value: string;
    late_fee_percent_base: string;
    late_fee_after_days: number;
    inactivity_alert_days: number;
  };
}) {
  const [state, action, pending] = useActionState(updateGymSettingsAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="graceDays">Días de gracia</Label>
          <Input id="graceDays" name="graceDays" type="number" min={0} max={60} defaultValue={settings.grace_days} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dueSoonDays">Aviso “vence pronto”</Label>
          <Input
            id="dueSoonDays"
            name="dueSoonDays"
            type="number"
            min={0}
            max={30}
            defaultValue={settings.due_soon_days}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invoiceLeadDays">Días de anticipación</Label>
          <Input
            id="invoiceLeadDays"
            name="invoiceLeadDays"
            type="number"
            min={0}
            max={31}
            defaultValue={settings.invoice_lead_days}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="inactivityAlertDays">Aviso por inactividad</Label>
          <Input
            id="inactivityAlertDays"
            name="inactivityAlertDays"
            type="number"
            min={3}
            max={90}
            defaultValue={settings.inactivity_alert_days}
          />
        </div>
      </div>

      <fieldset className="grid gap-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Recargo por pago atrasado</legend>
        <div className="grid gap-1.5">
          <Label htmlFor="lateFeeType">Tipo</Label>
          <select
            id="lateFeeType"
            name="lateFeeType"
            defaultValue={settings.late_fee_type}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="none">Sin recargo</option>
            <option value="fixed">Monto fijo</option>
            <option value="percent">Porcentaje</option>
          </select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="lateFeeValue">Valor</Label>
            <Input id="lateFeeValue" name="lateFeeValue" defaultValue={settings.late_fee_value} inputMode="decimal" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="lateFeeAfterDays">Después de (días)</Label>
            <Input
              id="lateFeeAfterDays"
              name="lateFeeAfterDays"
              type="number"
              min={0}
              max={90}
              defaultValue={settings.late_fee_after_days}
            />
          </div>
        </div>
        <fieldset className="grid gap-2" aria-describedby="lateFeePercentBase-help">
          <legend className="mb-1 text-sm font-medium">Si es porcentaje, se calcula sobre</legend>
          {[
            { value: 'invoice', label: 'La cuota completa' },
            { value: 'balance', label: 'Lo que el socio todavía debe' },
          ].map((option) => (
            <label key={option.value} className="flex min-h-11 items-center gap-2 text-sm md:min-h-0">
              <input
                type="radio"
                name="lateFeePercentBase"
                value={option.value}
                defaultChecked={settings.late_fee_percent_base === option.value}
                className="size-5 shrink-0 accent-primary"
              />
              {option.label}
            </label>
          ))}
          <p id="lateFeePercentBase-help" className="text-xs text-muted-foreground">
            Ejemplo: cuota de $30.000, pagó $20.000 y el recargo es del 10 %. Sobre la cuota completa son $3.000; sobre
            lo que todavía debe, $1.000.
          </p>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Se suma una sola vez por cuota. Al activarlo también alcanza a las cuotas que ya están vencidas hace más de
          esos días.
        </p>
      </fieldset>

      <Feedback state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar'}
      </Button>
    </form>
  );
}

export function CreateBranchForm({ gymId, slug }: { gymId: string; slug: string }) {
  const [state, action, pending] = useActionState(createBranchAction, initial);
  return (
    <form action={action} className="grid max-w-md gap-3">
      <input type="hidden" name="gymId" value={gymId} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1.5">
        <Label htmlFor="branch-name">Nueva sede</Label>
        <Input id="branch-name" name="name" required maxLength={80} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="branch-address">Dirección</Label>
        <Input id="branch-address" name="address" maxLength={200} />
      </div>
      <Feedback state={state} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? 'Creando…' : 'Agregar sede'}
      </Button>
    </form>
  );
}

export function BranchForm({
  branch,
  slug,
}: {
  branch: { id: string; name: string; address: string | null; active: boolean };
  slug: string;
}) {
  const [state, action, pending] = useActionState(updateBranchAction, initial);
  return (
    <form action={action} onSubmit={keepFormValues(action)} className="grid gap-2 rounded-lg border p-3">
      <input type="hidden" name="branchId" value={branch.id} />
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`name-${branch.id}`}>Nombre</Label>
          <Input id={`name-${branch.id}`} name="name" defaultValue={branch.name} required maxLength={80} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`address-${branch.id}`}>Dirección</Label>
          <Input id={`address-${branch.id}`} name="address" defaultValue={branch.address ?? ''} maxLength={200} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" value="true" defaultChecked={branch.active} className="size-4" />
        Activa
      </label>
      <Feedback state={state} />
      <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar sede'}
      </Button>
    </form>
  );
}
