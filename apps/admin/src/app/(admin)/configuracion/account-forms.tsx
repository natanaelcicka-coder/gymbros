'use client';

import { useActionState, useId } from 'react';
import { Button, Input } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { PasskeyConfirm } from '@/components/passkey-confirm';
import { OkIcon } from '@/components/status-icons';
import { changePasswordAction, signOutEverywhereAction, type AccountState } from '@/server/actions/account';

const initial: AccountState = {};
const label = 'grid content-start gap-1.5 text-sm font-semibold';
const field = 'h-10 max-w-sm rounded-xl bg-card font-normal';

export function PasswordForm({ email }: { email?: string }) {
  const helpId = useId();
  const [state, action, pending] = useActionState(changePasswordAction, initial);
  return (
    <form action={action} className="grid gap-4">
      {/* Oculto: le dice al gestor de contraseñas de qué cuenta es la contraseña nueva. */}
      {email && <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />}
      <div className="grid gap-1.5">
        <label className={label}>
          Contraseña nueva
          <Input
            name="password"
            type="password"
            required
            minLength={10}
            maxLength={72}
            autoComplete="new-password"
            aria-describedby={helpId}
            className={field}
          />
        </label>
        <p id={helpId} className="text-xs text-muted-foreground">
          Entre 10 y 72 caracteres.
        </p>
      </div>
      <label className={label}>
        Repetí la contraseña
        <Input
          name="confirm"
          type="password"
          required
          minLength={10}
          maxLength={72}
          autoComplete="new-password"
          className={field}
        />
      </label>
      <label className={label}>
        Código de tu app
        <Input
          name="codigo"
          required
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="one-time-code"
          className="h-10 w-36 rounded-xl bg-card font-semibold tracking-[0.3em] tabular-nums"
        />
      </label>
      <PasskeyConfirm />
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {state.ok && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-semibold">
          <OkIcon className="size-4 text-success" />
          Contraseña cambiada.
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-10 w-fit rounded-full px-5 font-semibold">
        {pending ? 'Cambiando…' : 'Cambiar contraseña'}
      </Button>
    </form>
  );
}

export function SignOutEverywhere() {
  const [state, action, pending] = useActionState(signOutEverywhereAction, initial);
  return (
    <form
      action={action}
      // Corta también la sesión de este dispositivo: se pide confirmación antes de mandar.
      onSubmit={(event) => {
        const sure = window.confirm(
          '¿Cerrás la sesión en todos los dispositivos? En este también vas a tener que volver a entrar.',
        );
        if (!sure) event.preventDefault();
      }}
      className="grid gap-3"
    >
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {/* h-auto y whitespace-normal: en 375 px el texto no entra en una línea. */}
      <Button
        type="submit"
        variant="outline"
        disabled={pending}
        className="h-auto min-h-10 w-fit max-w-full whitespace-normal rounded-full px-5 py-2 font-semibold max-md:h-auto max-md:min-h-11"
      >
        Cerrar sesión en todos los dispositivos
      </Button>
    </form>
  );
}
