'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Mars, Venus } from 'lucide-react';
import type { BodyReminderMonths, BodySex } from '@gymbros/core';
import { Button } from '@gymbros/ui';
import {
  giveBodyConsentAction,
  setBodyReminderAction,
  setBodySexAction,
  withdrawBodyConsentAction,
  type BodyState,
} from '@/server/actions/body';

export const initial: BodyState = {};

export function Feedback({ state, okText = 'Guardado.' }: { state: BodyState; okText?: string }) {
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
        {okText}
      </p>
    );
  }
  return null;
}

/** Confirmación en dos pasos: el botón que se toca desaparece, así que el foco va a "Sí…" y, al cancelar, vuelve. */
export function useTwoStep() {
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (confirming) {
      opened.current = true;
      confirmRef.current?.focus();
    } else if (opened.current) {
      triggerRef.current?.focus();
    }
  }, [confirming]);

  return { confirming, setConfirming, confirmRef, triggerRef };
}

const SEXES = [
  { value: 'female', label: 'Femenino', Icon: Venus },
  { value: 'male', label: 'Masculino', Icon: Mars },
] as const;

/** La figura se elige una sola vez (decisión del dueño del 14/11/2026): por eso pide confirmación en dos pasos. */
export function SexChoice() {
  const [state, action, pending] = useActionState(setBodySexAction, initial);
  const { confirming, setConfirming, confirmRef, triggerRef } = useTwoStep();
  const [picked, setPicked] = useState<BodySex>('female');

  if (!confirming) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {SEXES.map(({ value, label, Icon }) => (
          <Button
            key={value}
            // Al tocar "Volver", el foco vuelve al botón que se había elegido.
            ref={value === picked ? triggerRef : undefined}
            type="button"
            variant="outline"
            className="h-auto min-h-28 flex-col gap-2 rounded-2xl text-base font-medium max-md:h-auto"
            onClick={() => {
              setPicked(value);
              setConfirming(true);
            }}
          >
            <Icon aria-hidden className="size-8" />
            {label}
          </Button>
        ))}
      </div>
    );
  }
  return (
    <form action={action} aria-labelledby="sex-ask" className="grid gap-3 rounded-2xl border p-4">
      <input type="hidden" name="sex" value={picked} />
      <p id="sex-ask" className="text-sm">
        Elegiste <span className="font-semibold">{SEXES.find((sex) => sex.value === picked)?.label}</span>. Después no
        se puede cambiar.
      </p>
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        <Button ref={confirmRef} type="submit" variant="brand" disabled={pending} aria-describedby="sex-ask">
          {pending ? 'Guardando…' : 'Confirmar'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
          Volver
        </Button>
      </div>
    </form>
  );
}

export function ConsentForm() {
  const [state, action, pending] = useActionState(giveBodyConsentAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <Feedback state={state} />
      <Button
        type="submit"
        variant="brand"
        className="h-12 w-full rounded-full text-base font-semibold max-md:h-12"
        disabled={pending}
      >
        {pending ? 'Guardando…' : 'Acepto y empiezo'}
      </Button>
    </form>
  );
}

const REMINDERS: { value: BodyReminderMonths; label: string }[] = [
  { value: 1, label: 'Cada mes' },
  { value: 2, label: 'Cada 2 meses' },
];

export function ReminderForm({ months }: { months: BodyReminderMonths }) {
  const [state, action, pending] = useActionState(setBodyReminderAction, initial);
  return (
    <form action={action} className="grid gap-2">
      <fieldset>
        <legend className="text-sm font-medium">Recordame volver a medirme</legend>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-full bg-muted p-1">
          {REMINDERS.map(({ value, label }) => {
            const active = months === value;
            return (
              <Button
                key={value}
                type="submit"
                name="months"
                value={value}
                aria-pressed={active}
                variant={active ? 'brand' : 'ghost'}
                disabled={pending}
                className={active ? 'rounded-full font-semibold' : 'rounded-full text-muted-foreground'}
              >
                {label}
              </Button>
            );
          })}
        </div>
      </fieldset>
      <Feedback state={state} />
    </form>
  );
}

export function WithdrawForm() {
  const [state, action, pending] = useActionState(withdrawBodyConsentAction, initial);
  const { confirming, setConfirming, confirmRef, triggerRef } = useTwoStep();

  if (!confirming) {
    return (
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        className="h-auto min-h-11 w-full whitespace-normal py-2 text-destructive hover:text-destructive max-md:h-auto"
        onClick={() => setConfirming(true)}
      >
        Dejar de usar Mi progreso y borrar mis medidas
      </Button>
    );
  }
  return (
    <form
      action={action}
      aria-labelledby="withdraw-ask"
      className="grid gap-3 rounded-2xl border border-destructive p-4"
    >
      <p id="withdraw-ask" className="text-sm">
        ¿Seguro? Se borran <span className="font-semibold">todas tus mediciones</span> y no se pueden recuperar.
      </p>
      <Feedback state={state} />
      <div className="flex flex-wrap gap-2">
        <Button ref={confirmRef} type="submit" variant="destructive" disabled={pending} aria-describedby="withdraw-ask">
          {pending ? 'Borrando…' : 'Sí, borrar todo'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
