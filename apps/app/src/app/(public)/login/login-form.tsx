"use client";

import { useActionState } from "react";
import { Button, Input, Label } from "@gymbros/ui";
import {
  signIn,
  signInWithGoogle,
  type AuthState,
} from "@/server/actions/auth";

const initial: AuthState = {};

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, initial);
  const [googleState, googleAction, googlePending] = useActionState(
    signInWithGoogle,
    initial,
  );

  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-3">
        <input type="hidden" name="next" value={next} />
        <div className="grid gap-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            inputMode="email"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="password">Contraseña</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        {(state.error ?? googleState.error) && (
          <p role="alert" className="text-sm text-destructive">
            {state.error ?? googleState.error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Entrando…" : "Entrar"}
        </Button>
      </form>

      <form action={googleAction}>
        <input type="hidden" name="next" value={next} />
        <Button
          type="submit"
          variant="outline"
          className="w-full"
          disabled={googlePending}
        >
          Entrar con Google
        </Button>
      </form>
    </div>
  );
}
