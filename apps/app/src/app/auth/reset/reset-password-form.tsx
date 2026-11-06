"use client";

import { useActionState } from "react";
import { Button, Input, Label } from "@gymbros/ui";
import { resetPassword, type AuthState } from "@/server/actions/auth";

const initial: AuthState = {};

export function ResetPasswordForm() {
  const [state, action, pending] = useActionState(resetPassword, initial);

  return (
    <form action={action} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="password">Contraseña nueva</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
        />
        <p className="text-xs text-muted-foreground">Al menos 10 caracteres.</p>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Guardando…" : "Guardar contraseña"}
      </Button>
    </form>
  );
}
