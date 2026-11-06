"use client";

import { useActionState } from "react";
import { Button, Input, Label } from "@gymbros/ui";
import { forgotPassword, type AuthState } from "@/server/actions/auth";

const initial: AuthState = {};

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(forgotPassword, initial);

  return (
    <form action={action} className="grid gap-3">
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
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p role="status" className="text-sm">
          {state.notice}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Mandando…" : "Mandame el link"}
      </Button>
    </form>
  );
}
