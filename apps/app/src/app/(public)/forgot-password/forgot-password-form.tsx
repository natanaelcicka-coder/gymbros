'use client';

import { useActionState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { EmailSentNotice } from '@/components/email-sent-notice';
import { forgotPassword, type AuthState } from '@/server/actions/auth';

const initial: AuthState = {};

export function ForgotPasswordForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(forgotPassword, initial);

  if (state.notice) {
    return (
      <EmailSentNotice title="Enlace de recuperación enviado" retryHref="/forgot-password">
        {state.notice}
      </EmailSentNotice>
    );
  }

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required inputMode="email" />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="brand" disabled={pending}>
        {pending ? 'Mandando…' : 'Mandame el link'}
      </Button>
    </form>
  );
}
