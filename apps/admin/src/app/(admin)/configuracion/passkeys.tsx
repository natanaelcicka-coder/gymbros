'use client';

import { useId, useState } from 'react';
import { formatDate, gymToday } from '@gymbros/core';
import { Button, Input } from '@gymbros/ui';
import { Notice } from '@/components/admin-ui';
import { OkIcon } from '@/components/status-icons';
import {
  finishPasskeyAction,
  removePasskeyAction,
  startPasskeyAction,
  type PasskeyState,
} from '@/server/actions/passkeys';

type Passkey = { id: string; friendly_name?: string; created_at: string; last_used_at?: string };

const DEFAULT_NAME = 'Llave de acceso';
const ADD_FAILED = 'No pudimos agregar la llave de acceso. Probá de nuevo con un código nuevo.';
const REMOVE_FAILED = 'No pudimos quitar la llave de acceso. Probá de nuevo.';
// Cerrar el cartel del navegador (o dejarlo vencer) no es un error: se avisa sin alarma.
const CANCELLED = 'No se agregó ninguna llave. Para probar de nuevo, escribí un código nuevo.';
const label = 'grid content-start gap-1.5 text-sm font-semibold';
const field = 'h-10 rounded-xl bg-card font-normal';
// created_at y last_used_at son timestamptz: el día se lee en la zona horaria de Argentina.
const day = (timestamp: string) => formatDate(gymToday(new Date(timestamp)));

/**
 * Alta y baja de las llaves de la propia cuenta. La Admin no tiene cliente de Supabase en el navegador:
 * acá solo corre la ceremonia WebAuthn; el desafío y la verificación van por Server Actions.
 */
export function Passkeys({ passkeys }: { passkeys: Passkey[] }) {
  const helpId = useId();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setStatus(null);
    // Se mira antes de pedir el desafío: si el navegador no puede, no se gasta el código.
    if (!window.PublicKeyCredential || typeof PublicKeyCredential.parseCreationOptionsFromJSON !== 'function') {
      return setError('Tu navegador no soporta llaves de acceso.');
    }
    setBusy(true);
    try {
      const start = await startPasskeyAction({ codigo: code });
      if (!start.options || !start.challengeId) return setError(start.error ?? ADD_FAILED);

      const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(start.options);
      // Se suma a lo que pida Auth, nunca se afloja: la llave tiene que servir para entrar sin email (descubrible) y pedir PIN o huella.
      publicKey.authenticatorSelection = {
        ...publicKey.authenticatorSelection,
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      };
      const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
      if (!credential) return setError(ADD_FAILED);

      const result = await finishPasskeyAction({
        challengeId: start.challengeId,
        credential: credential.toJSON(),
        name,
      });
      if (result.error) return setError(result.error);
      setName('');
      setStatus('Llave de acceso agregada.');
    } catch (e) {
      const kind = e instanceof DOMException ? e.name : '';
      if (kind === 'NotAllowedError') setStatus(CANCELLED);
      // InvalidStateError: el dispositivo ya guarda una llave de esta cuenta (Auth la manda en excludeCredentials).
      else if (kind === 'InvalidStateError') setError('Este dispositivo ya tiene una llave de acceso de tu cuenta.');
      else setError(ADD_FAILED);
    } finally {
      // El código ya se usó: otro intento necesita uno nuevo.
      setCode('');
      setBusy(false);
    }
  }

  async function remove(passkeyId: string, title: string) {
    if (busy || !window.confirm(`¿Quitás la llave «${title}»? No vas a poder entrar más con ella.`)) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    const result = await removePasskeyAction(passkeyId).catch((): PasskeyState => ({ error: REMOVE_FAILED }));
    setBusy(false);
    if (result.error) return setError(result.error);
    setStatus('Llave de acceso quitada.');
  }

  return (
    <div className="grid gap-5">
      {passkeys.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no tenés llaves de acceso.</p>
      ) : (
        <ul className="grid gap-2">
          {passkeys.map((passkey) => {
            const title = passkey.friendly_name || DEFAULT_NAME;
            return (
              <li key={passkey.id} className="flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3">
                <div className="grid min-w-0 gap-0.5">
                  <p className="font-semibold [overflow-wrap:anywhere]">{title}</p>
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
                  aria-label={`Quitar llave ${title}`}
                  disabled={busy}
                  onClick={() => remove(passkey.id, title)}
                  className="rounded-full"
                >
                  Quitar
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={add} className="grid gap-4 border-t pt-5">
        <div className="grid gap-1.5">
          <label className={label}>
            Nombre de la llave
            <Input
              autoComplete="off"
              maxLength={60}
              aria-describedby={helpId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={field}
            />
          </label>
          <p id={helpId} className="text-xs text-muted-foreground">
            Opcional, para reconocerla después. Por ejemplo: «Mi compu».
          </p>
        </div>
        <label className={label}>
          Código de tu app
          <Input
            name="codigo"
            required
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${field} w-36 font-semibold tracking-[0.3em] tabular-nums`}
          />
        </label>
        {error && <Notice tone="danger">{error}</Notice>}
        {status && (
          <p role="status" className="flex items-center gap-1.5 text-sm font-semibold">
            {status !== CANCELLED && <OkIcon className="size-4 text-success" />}
            {status}
          </p>
        )}
        {/* aria-disabled y no disabled: al terminar, el foco del teclado sigue en el botón. */}
        <Button
          type="submit"
          aria-disabled={busy}
          className="h-10 w-fit rounded-full px-5 font-semibold aria-disabled:opacity-50"
        >
          Agregar llave de acceso
        </Button>
      </form>
    </div>
  );
}
