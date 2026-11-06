'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/client';

/** Quitar el factor pide un código válido primero: es una acción destructiva y de seguridad. */
export function RemoveMfa({ factorId }: { factorId: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();

    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
    if (challengeError || !challenge) {
      setBusy(false);
      setError('No pudimos validar el código. Probá de nuevo.');
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challenge.id,
      code: code.replace(/\D/g, ''),
    });
    if (verifyError) {
      setBusy(false);
      setError('Ese código no es válido.');
      return;
    }

    const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId });
    setBusy(false);
    if (unenrollError) {
      setError('No pudimos quitarla. Probá de nuevo.');
      return;
    }
    router.replace('/perfil');
    router.refresh();
  }

  return (
    <form onSubmit={remove} className="grid gap-2">
      <div className="grid gap-1.5">
        <Label htmlFor="mfa-code">Código actual de 6 números</Label>
        <Input
          id="mfa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" variant="outline" disabled={busy}>
        {busy ? 'Quitando…' : 'Quitar verificación en dos pasos'}
      </Button>
    </form>
  );
}
