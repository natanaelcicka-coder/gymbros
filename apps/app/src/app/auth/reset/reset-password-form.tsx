'use client';

import { useActionState } from 'react';
import { Button, Label } from '@gymbros/ui';
import { PasswordInput } from '@/components/password-input';
import { resetPassword, type AuthState } from '@/server/actions/auth';

const initial: AuthState = {};

export function ResetPasswordForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(resetPassword, initial);

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <Label htmlFor="password">Contraseña nueva</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={10} />
        <p className="text-xs text-muted-foreground">Al menos 10 caracteres.</p>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="brand" disabled={pending}>
        {pending ? 'Guardando…' : 'Guardar contraseña'}
      </Button>
    </form>
  );
}
