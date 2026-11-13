'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from '@gymbros/ui';
import { chooseSaasPlanAction, redeemPromoAction, type SaasPlanState } from '@/server/actions/saas-plan';

const initial: SaasPlanState = {};

export type PlanOption = {
  code: string;
  name: string;
  members: string;
  branches: string;
  /** "$ 50.000,00 por mes", o null si el plan no tiene costo. */
  price: string | null;
  current: boolean;
  /** El plan actual y activo no se vuelve a elegir; en prueba sí (para quedárselo). */
  choosable: boolean;
  tooSmall: string | null;
};

export function PlanPicker({ gymId, slug, plans }: { gymId: string; slug: string; plans: PlanOption[] }) {
  const [state, action, pending] = useActionState(chooseSaasPlanAction, initial);
  const [confirming, setConfirming] = useState<PlanOption | null>(null);
  const [chosen, setChosen] = useState<PlanOption | null>(null);
  // A qué "Elegir este plan" vuelve el foco al cancelar.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  // state.ok queda del cambio anterior: mientras guarda otro, no se muestra.
  const done = Boolean(state.ok && chosen && !pending);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
    else if (returnTo) document.getElementById(`choose-${returnTo}`)?.focus();
  }, [confirming, returnTo]);

  // Al cambiar, la tarjeta deja de ofrecer el plan y su formulario desaparece: el foco va al aviso.
  useEffect(() => {
    if (done) statusRef.current?.focus();
  }, [done]);

  return (
    <div className="grid gap-3">
      <p ref={statusRef} role="status" tabIndex={-1} className="text-sm text-success outline-none empty:hidden">
        {done && chosen
          ? `Listo: ya estás en el plan ${chosen.name}.${chosen.price ? ' El equipo de GymBrOS te manda la factura.' : ''}`
          : null}
      </p>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <li key={plan.code} className="flex min-w-0 flex-col gap-2 rounded-xl border p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="min-w-0 break-words text-base font-semibold">{plan.name}</h3>
              {plan.current && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                  <CheckCircle2 aria-hidden className="size-4" />
                  Tu plan
                </span>
              )}
            </div>
            <span>{plan.members}</span>
            <span>{plan.branches}</span>
            <span className="font-medium">{plan.price ?? 'Sin costo'}</span>

            <div className="mt-auto pt-2">
              {!plan.choosable ? null : plan.tooSmall ? (
                <div className="grid gap-1">
                  <Button type="button" variant="outline" disabled aria-describedby={`too-small-${plan.code}`}>
                    Elegir este plan
                  </Button>
                  <span id={`too-small-${plan.code}`} className="text-xs text-muted-foreground">
                    {plan.tooSmall}
                  </span>
                </div>
              ) : confirming?.code === plan.code ? (
                <form
                  action={action}
                  onSubmit={() => setChosen(plan)}
                  className="grid gap-2"
                  aria-labelledby={`confirm-${plan.code}`}
                >
                  <input type="hidden" name="gymId" value={gymId} />
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="planCode" value={plan.code} />
                  <p id={`confirm-${plan.code}`}>
                    {plan.price
                      ? `¿Pasás al plan ${plan.name} por ${plan.price}? El equipo de GymBrOS te manda la factura.`
                      : `¿Pasás al plan ${plan.name}?`}
                  </p>
                  {state.error && chosen?.code === plan.code && !pending && (
                    <p role="alert" className="text-destructive">
                      {state.error}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button ref={confirmRef} type="submit" disabled={pending}>
                      {pending ? 'Cambiando…' : 'Sí, cambiar'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        setReturnTo(plan.code);
                        setConfirming(null);
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </form>
              ) : (
                <Button
                  id={`choose-${plan.code}`}
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setReturnTo(null);
                    setConfirming(plan);
                  }}
                >
                  {plan.current ? 'Quedarme con este plan' : 'Elegir este plan'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PromoForm({
  gymId,
  slug,
  defaultCode,
  signupError,
}: {
  gymId: string;
  slug: string;
  /** El código del alta que no se pudo aplicar (vino en el link): ya queda escrito. */
  defaultCode: string;
  signupError: string | null;
}) {
  const [state, action, pending] = useActionState(redeemPromoAction, initial);
  const showSignupError = signupError && !state.ok && !state.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>¿Tenés un código de promoción?</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="grid max-w-md gap-3">
          <input type="hidden" name="gymId" value={gymId} />
          <input type="hidden" name="slug" value={slug} />
          {showSignupError && (
            <p role="alert" className="text-sm text-destructive">
              {signupError}
            </p>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="promo-code">Código</Label>
            <Input
              id="promo-code"
              name="code"
              // React vacía el formulario al terminar: si hubo error, vuelve lo que escribió.
              defaultValue={state.error ? state.code : state.ok ? '' : defaultCode}
              required
              maxLength={32}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="uppercase"
              aria-invalid={state.error ? true : undefined}
              aria-describedby={state.error ? 'promo-code-error' : undefined}
            />
          </div>
          {state.error && (
            <p id="promo-code-error" role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
          {state.ok && (
            <p role="status" className="text-sm text-success">
              {state.message}
            </p>
          )}
          <Button type="submit" variant="outline" className="w-fit" disabled={pending}>
            {pending ? 'Aplicando…' : 'Usar el código'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
