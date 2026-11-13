'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Input, Label } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/client';

type Mode = 'enroll' | 'challenge';
type Enrollment = { factorId: string; qr: string; secret: string };

/**
 * Alta y verificación del factor TOTP. El secreto y el QR se piden al servidor de Supabase
 * desde el navegador del propio usuario: nunca pasan por nuestros logs.
 */
export function MfaForm({ mode, next }: { mode: Mode; next: string }) {
  const router = useRouter();
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    setError(null);
    const supabase = createClient();

    // Un intento de alta que quedó a medias deja un factor sin verificar: se limpia.
    const { data: factors } = await supabase.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) {
      if (factor.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }

    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'GymBrOS',
    });
    setBusy(false);
    if (enrollError || !data) {
      setError('No pudimos generar el código. Probá de nuevo en un momento.');
      return;
    }
    setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();

    const factorId = enrollment?.factorId ?? (await firstVerifiedFactorId(supabase));
    if (!factorId) {
      setBusy(false);
      setError('No encontramos tu verificación. Recargá la página.');
      return;
    }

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
    setBusy(false);
    if (verifyError) {
      setError('Ese código no es válido. Fijate que sea el de ahora.');
      return;
    }
    // La cookie ya quedó con aal2: refrescar hace que el servidor la vea.
    router.replace(next);
    router.refresh();
  }

  if (mode === 'enroll' && !enrollment) {
    return (
      <div className="grid gap-3">
        <p className="text-sm">
          Instalá Google Authenticator o una app parecida, tocá el botón y escaneá el código QR con la app. Desde ahí,
          cada vez que entres al panel te va a pedir el código de 6 números que muestra.
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="button" onClick={start} disabled={busy}>
          {busy ? 'Generando…' : 'Mostrar el código QR'}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={verify} className="grid gap-3">
      {enrollment && (
        <div className="grid gap-2">
          {/* El QR viene como SVG en data URL desde Supabase Auth. Fondo blanco fijo: en oscuro no se escanea. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={enrollment.qr}
            alt="Código QR para la app de autenticación"
            width={200}
            height={200}
            className="rounded-lg bg-white p-2"
          />
          <p className="text-sm text-muted-foreground">
            ¿No podés escanear? Escribí este código en la app: <code className="font-mono">{enrollment.secret}</code>
          </p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="code">Código de 6 números</Label>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="123456"
        />
        <p className="text-xs text-muted-foreground">
          Escribí el código de 6 números que muestra tu app de autenticación.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Verificando…' : 'Verificar'}
      </Button>
    </form>
  );
}

async function firstVerifiedFactorId(supabase: ReturnType<typeof createClient>) {
  const { data } = await supabase.auth.mfa.listFactors();
  return data?.totp.find((f) => f.status === 'verified')?.id ?? null;
}
