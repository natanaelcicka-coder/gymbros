'use client';

import { useActionState } from 'react';
import { Button } from '@gymbros/ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { saveBetaAction, saveFeaturesAction, savePlanAction, type PlanState } from '@/server/actions/plans';

const initial: PlanState = {};
// Solo tokens: en la tarjeta de Max (.dark) los mismos nombres dan campos oscuros con buen contraste.
const field =
  'h-10 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-sm text-foreground outline-none transition-shadow focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelText = 'text-sm font-semibold';
const sectionTitle = 'text-sm font-bold';
const formBox = 'grid gap-3 border-t pt-5';

export function PlanForm({
  plan,
}: {
  plan: {
    code: string;
    name: string;
    max_active_members: number | null;
    max_staff: number | null;
    max_branches: number | null;
    max_csv_exports_per_day: number | null;
    monthly_price: string;
  };
}) {
  const [state, action, pending] = useActionState(savePlanAction, initial);
  const helpId = `plan-help-${plan.code}`;
  const priceHelpId = `plan-price-help-${plan.code}`;
  // Tras un error vuelve lo tipeado: React 19 resetea el formulario a estos defaultValue.
  const typed = state.values;
  return (
    <form action={action} className={formBox}>
      <input type="hidden" name="code" value={plan.code} />
      <div className="grid gap-0.5">
        <h3 className={sectionTitle}>Límites y precio</h3>
        <p id={helpId} className="text-xs text-muted-foreground">
          Límite vacío = sin límite. El precio nuevo se publica en la landing.
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="grid gap-1.5">
          <span className={labelText}>Socios</span>
          <input
            name="maxMembers"
            type="number"
            min={1}
            defaultValue={typed?.maxMembers ?? plan.max_active_members ?? ''}
            aria-describedby={helpId}
            className={field}
          />
        </label>
        <label className="grid gap-1.5">
          <span className={labelText}>Equipo</span>
          <input
            name="maxStaff"
            type="number"
            min={1}
            defaultValue={typed?.maxStaff ?? plan.max_staff ?? ''}
            aria-describedby={helpId}
            className={field}
          />
        </label>
        <label className="grid gap-1.5">
          <span className={labelText}>Sedes</span>
          <input
            name="maxBranches"
            type="number"
            min={1}
            defaultValue={typed?.maxBranches ?? plan.max_branches ?? ''}
            aria-describedby={helpId}
            className={field}
          />
        </label>
      </div>
      <label className="grid gap-1.5">
        <span className={labelText}>Exportaciones CSV por día</span>
        <input
          name="maxExports"
          type="number"
          min={1}
          defaultValue={typed?.maxExports ?? plan.max_csv_exports_per_day ?? ''}
          aria-describedby={helpId}
          className={field}
        />
      </label>
      <div className="grid gap-1.5">
        <label className="grid gap-1.5">
          <span className={labelText}>Precio por mes</span>
          <input
            name="price"
            inputMode="decimal"
            maxLength={20}
            defaultValue={typed?.price ?? plan.monthly_price}
            aria-describedby={priceHelpId}
            className={field}
          />
        </label>
        <p id={priceHelpId} className="text-xs text-muted-foreground">
          Escribilo sin $ ni coma de miles: 60000 o 60.000. Vale para las facturas que emitas desde ahora: las ya
          emitidas no cambian y los gimnasios con precio especial siguen con el suyo.
        </p>
      </div>
      <Button type="submit" disabled={pending} className="h-10 w-fit rounded-full px-5 font-semibold">
        {pending ? 'Guardando…' : 'Guardar plan'}
      </Button>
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

export function FeatureForm({
  code,
  enabled,
  catalog,
}: {
  code: string;
  enabled: string[];
  catalog: { code: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(saveFeaturesAction, initial);
  return (
    <form action={action} className={formBox}>
      <input type="hidden" name="code" value={code} />
      <fieldset className="grid gap-2">
        <legend className={`${sectionTitle} mb-2`}>Funciones incluidas</legend>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
          {catalog.map((feature) => (
            <label
              key={feature.code}
              className="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors hover:bg-muted has-[:checked]:border-brand has-[:checked]:bg-accent has-[:checked]:text-accent-foreground"
            >
              <input
                type="checkbox"
                name="feature"
                value={feature.code}
                // Tras un error quedan los tildes que se mandaron, no los guardados.
                defaultChecked={(state.features ?? enabled).includes(feature.code)}
                className="size-4 shrink-0 accent-brand"
              />
              {feature.label}
            </label>
          ))}
        </div>
      </fieldset>
      <Button
        type="submit"
        variant="outline"
        disabled={pending}
        className="h-10 w-fit rounded-full bg-card px-5 font-semibold"
      >
        {pending ? 'Guardando…' : 'Guardar funciones'}
      </Button>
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

/** Interruptor "Beta" de una función del catálogo (solo superadmin). En beta la ven solo los Max del grupo beta. */
export function BetaForm({ feature, beta }: { feature: { code: string; label: string }; beta: boolean }) {
  const [state, action, pending] = useActionState(saveBetaAction, initial);
  return (
    <form
      action={action}
      // Poner en beta le saca la función a los gimnasios fuera del grupo beta: se confirma antes de mandar.
      onSubmit={(event) => {
        if (
          !beta &&
          !window.confirm(
            `¿Ponés «${feature.label}» en beta? Solo la van a ver los gimnasios Max del grupo beta; al resto se le saca.`,
          )
        )
          event.preventDefault();
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="feature" value={feature.code} />
      <input type="hidden" name="beta" value={String(!beta)} />
      <Button
        type="submit"
        variant="outline"
        disabled={pending}
        aria-label={`${beta ? 'Sacar del beta' : 'Poner en beta'}: ${feature.label}`}
        className="h-10 rounded-full bg-card px-4 font-semibold"
      >
        {pending ? 'Guardando…' : beta ? 'Sacar del beta' : 'Poner en beta'}
      </Button>
      {state.error && (
        <p role="alert" className="flex basis-full items-start gap-1.5 text-sm font-medium text-destructive">
          <DangerIcon className="mt-px size-4" />
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="flex basis-full items-start gap-1.5 text-sm font-semibold text-success">
          <OkIcon className="mt-px size-4" />
          {state.ok}
        </p>
      )}
    </form>
  );
}
