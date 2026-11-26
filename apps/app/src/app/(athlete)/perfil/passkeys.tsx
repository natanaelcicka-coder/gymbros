'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { formatDate, gymToday } from '@gymbros/core';
import { Button, Input, Label } from '@gymbros/ui';
import { passkeyError, toUserError } from '@/lib/errors';
import { registerPasskey } from '@/lib/passkey';
import { createClient } from '@/lib/supabase/client';

type Passkey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };
type Failure = { code: string; message: string };
type AuthFailure = { code?: string; name?: string };

const DEFAULT_NAME = 'Llave de acceso';
const nameSchema = z.string().trim().max(60);
// created_at y last_used_at son timestamptz: el día se lee en la zona del gimnasio.
const day = (timestamp: string) => formatDate(gymToday(new Date(timestamp)));

/**
 * Alta y baja de llaves de acceso. La ceremonia WebAuthn solo puede correr en el navegador del usuario,
 * y Supabase Auth exige la sesión con el segundo factor (si lo tiene) para agregar o quitar.
 */
export function Passkeys({ passkeys }: { passkeys: Passkey[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run(task: () => Promise<{ error: AuthFailure | null }>, doneText: string) {
    setBusy(true);
    setFailure(null);
    setDone(null);
    const { error } = await task().catch((thrown: AuthFailure) => ({ error: thrown }));
    setBusy(false);
    // Cerrar el cartel del navegador no es un error: passkeyError devuelve null y no se muestra nada.
    if (error) return setFailure(passkeyError(error));
    setDone(doneText);
    router.refresh();
  }

  function add(event: React.FormEvent) {
    event.preventDefault();
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) {
      return setFailure({ code: 'INVALID_INPUT', message: 'El nombre puede tener hasta 60 caracteres.' });
    }
    if (!window.PublicKeyCredential) return setFailure(toUserError({ code: 'P0001', message: 'PASSKEY_UNSUPPORTED' }));
    void run(async () => {
      const supabase = createClient();
      const { data, error } = await registerPasskey(supabase.auth.passkey);
      if (error || !data) return { error: error ?? {} };
      // La ceremonia no acepta nombre: se pone después. Si esto falla, la llave igual quedó agregada.
      await supabase.auth.passkey.update({ passkeyId: data.id, friendlyName: parsed.data || DEFAULT_NAME });
      setName('');
      return { error: null };
    }, 'Llave de acceso agregada.');
  }

  function remove(passkeyId: string, label: string) {
    if (!window.confirm(`¿Quitás la llave «${label}»? No vas a poder entrar más con ella.`)) return;
    void run(() => createClient().auth.passkey.delete({ passkeyId }), 'Llave de acceso quitada.');
  }

  return (
    <div className="grid gap-3">
      {passkeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no tenés llaves de acceso.</p>
      ) : (
        <ul className="grid gap-2">
          {passkeys.map((passkey) => {
            const label = passkey.friendly_name || DEFAULT_NAME;
            return (
              <li key={passkey.id} className="flex items-center justify-between gap-3 rounded-2xl border bg-card p-3">
                <div className="grid min-w-0 gap-0.5">
                  <p className="min-w-0 font-medium [overflow-wrap:anywhere]">{label}</p>
                  <p className="text-sm text-muted-foreground">
                    Agregada el {day(passkey.created_at)}
                    <br />
                    {passkey.last_used_at ? `Último uso: ${day(passkey.last_used_at)}` : 'Sin usar todavía'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Quitar llave ${label}`}
                  disabled={busy}
                  onClick={() => remove(passkey.id, label)}
                >
                  Quitar
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={add} className="grid gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="passkey-name">Nombre de la llave</Label>
          <Input
            id="passkey-name"
            autoComplete="off"
            maxLength={60}
            aria-describedby="passkey-name-help"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p id="passkey-name-help" className="text-xs text-muted-foreground">
            Opcional, para reconocerla después. Por ejemplo: «Mi celular».
          </p>
        </div>
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure.message}{' '}
            {failure.code === 'PASSKEY_MFA_REQUIRED' && (
              <Link
                className="font-medium text-foreground underline underline-offset-4"
                href="/seguridad/mfa?next=/perfil"
              >
                Ingresar el código
              </Link>
            )}
          </p>
        )}
        {done && (
          <p role="status" className="text-sm text-success">
            {done}
          </p>
        )}
        <Button type="submit" variant="outline" disabled={busy}>
          Agregar llave de acceso
        </Button>
      </form>
    </div>
  );
}
