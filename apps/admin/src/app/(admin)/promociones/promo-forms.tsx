'use client';

import { useActionState, useRef, useState } from 'react';
import { Button } from '@gymbros/ui';
import { DangerIcon, OkIcon } from '@/components/status-icons';
import { randomPromoCode } from '@/lib/saas';
import { createPromoAction, setPromoActiveAction, type PromoState } from '@/server/actions/promos';

const initial: PromoState = {};
const field =
  'h-10 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-sm outline-none transition-shadow focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring';
const labelClass = 'grid gap-1.5 text-sm font-semibold';
const help = 'text-xs font-normal text-muted-foreground';
const legend = 'mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground';
const fieldset = 'grid gap-4 border-t pt-4 first:border-t-0 first:pt-0 sm:grid-cols-2';

export function CreatePromo({ plans }: { plans: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createPromoAction, initial);
  const [kind, setKind] = useState('free_days');
  const codeRef = useRef<HTMLInputElement>(null);
  // React vacía el formulario al terminar la acción. Con error, los defaultValue vuelven a lo cargado
  // (los select llevan key: React no actualiza su valor por defecto sin volver a montarlos).
  const v = state.values ?? {};

  return (
    <form action={action} onReset={() => setKind(state.values?.kind ?? 'free_days')} className="grid gap-4">
      <fieldset className={fieldset}>
        <legend className={legend}>El código</legend>
        <div className="grid gap-1.5 text-sm sm:col-span-2">
          <label htmlFor="promo-code" className="font-semibold">
            Código
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="promo-code"
              ref={codeRef}
              name="code"
              defaultValue={v.code}
              required
              minLength={4}
              maxLength={32}
              pattern="[A-Za-z0-9][A-Za-z0-9\-]{2,30}[A-Za-z0-9]"
              autoComplete="off"
              aria-describedby="promo-code-help"
              className={`${field} max-w-sm flex-1 font-mono font-bold uppercase tracking-wider`}
            />
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-full bg-card px-4"
              onClick={() => {
                if (codeRef.current) codeRef.current.value = randomPromoCode();
              }}
            >
              Generar uno
            </Button>
          </div>
          <span id="promo-code-help" className={help}>
            De 4 a 32 letras, números o guiones. Se guarda en mayúsculas.
          </span>
        </div>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>Beneficio</legend>
        <label className={`${labelClass} sm:col-span-2`}>
          Qué da
          <select
            key={v.kind ?? 'free_days'}
            name="kind"
            defaultValue={v.kind ?? 'free_days'}
            onChange={(event) => setKind(event.target.value)}
            className={`${field} sm:max-w-sm`}
          >
            <option value="free_days">Días gratis de un plan</option>
            <option value="percent_off">Descuento en la factura</option>
          </select>
        </label>

        {/* Solo se muestran (y se mandan) los campos del tipo elegido. */}
        {kind === 'free_days' ? (
          <>
            <label className={labelClass}>
              Plan
              <select key={v.planCode} name="planCode" defaultValue={v.planCode} required className={field}>
                {plans.map((plan) => (
                  <option key={plan.code} value={plan.code}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Días gratis
              <input
                name="freeDays"
                type="number"
                min={1}
                max={365}
                required
                defaultValue={v.freeDays ?? 30}
                className={field}
              />
              <span className={help}>Entre 1 y 365.</span>
            </label>
          </>
        ) : (
          <>
            <label className={labelClass}>
              Descuento (%)
              <input
                name="percentOff"
                type="number"
                min={1}
                max={100}
                required
                defaultValue={v.percentOff}
                className={field}
              />
              <span className={help}>Entre 1 y 100.</span>
            </label>
            <label className={labelClass}>
              Durante (meses)
              <input
                name="discountMonths"
                type="number"
                min={1}
                max={24}
                required
                defaultValue={v.discountMonths}
                className={field}
              />
              <span className={help}>Entre 1 y 24.</span>
            </label>
          </>
        )}
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>Límites</legend>
        <label className={labelClass}>
          Vence (vacío = no vence)
          <input name="expiresOn" type="date" defaultValue={v.expiresOn} className={field} />
        </label>
        <label className={labelClass}>
          Cupo de usos (vacío = sin cupo)
          <input
            name="maxRedemptions"
            type="number"
            min={1}
            max={100000}
            defaultValue={v.maxRedemptions}
            className={field}
          />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Nota interna (opcional)
          <input name="note" maxLength={200} defaultValue={v.note} className={field} />
          <span className={help}>Solo la ve el equipo de GymBrOS. Hasta 200 caracteres.</span>
        </label>
      </fieldset>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-4">
        <Button type="submit" disabled={pending} className="h-10 rounded-full px-5 font-semibold">
          {pending ? 'Creando…' : 'Crear código'}
        </Button>
        <p aria-live="polite" className="text-sm font-semibold">
          {state.error && (
            <span className="inline-flex items-center gap-1.5 text-destructive">
              <DangerIcon className="size-4" />
              {state.error}
            </span>
          )}
          {state.ok && (
            <span className="inline-flex items-center gap-1.5 text-success">
              <OkIcon className="size-4" />
              {state.ok}
            </span>
          )}
        </p>
      </div>
    </form>
  );
}

export function PromoToggle({ id, active }: { id: string; active: boolean }) {
  const [state, action, pending] = useActionState(setPromoActiveAction, initial);
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      {/* Pausar es reversible: contorno. Activar es la acción positiva: lima. */}
      <Button
        type="submit"
        size="sm"
        variant={active ? 'outline' : 'brand'}
        disabled={pending}
        className="w-fit rounded-full px-4 font-semibold"
      >
        {pending ? 'Guardando…' : active ? 'Pausar' : 'Activar'}
      </Button>
      {state.error && <p className="text-xs text-destructive">{state.error}</p>}
    </form>
  );
}
