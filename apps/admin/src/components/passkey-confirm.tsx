'use client';

import { useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { Button } from '@gymbros/ui';
import { startReauthPasskeyAction } from '@/server/actions/reauth';

const FAILED = 'No pudimos usar la llave de acceso. Probá de nuevo o usá el código.';
const subscribe = () => () => {};

/**
 * Alternativa al campo `codigo` del mismo formulario: firma con una llave de acceso y envía el formulario.
 * La firma viaja en el campo oculto `llave` y la verifica reauthenticate() en el servidor.
 */
export function PasskeyConfirm() {
  // En el servidor y en navegadores sin WebAuthn no se dibuja nada: queda solo el código.
  const supported = useSyncExternalStore(
    subscribe,
    () => typeof window.PublicKeyCredential?.parseRequestOptionsFromJSON === 'function',
    () => false,
  );
  const proof = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!supported) return null;

  async function onClick(event: MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    const code = form?.elements.namedItem('codigo');
    if (pending || !form || !(code instanceof HTMLInputElement) || !proof.current) return;
    setError(null);
    // Deshabilitado no se valida ni viaja: el resto del formulario (motivo, etc.) se revisa antes de gastar el desafío.
    code.disabled = true;
    if (!form.reportValidity()) {
      code.disabled = false;
      return;
    }
    setPending(true);
    try {
      const start = await startReauthPasskeyAction();
      if (!start.options || !start.challengeId) return setError(start.error ?? FAILED);
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(start.options);
      // Confirmar algo grave pide PIN o huella, no alcanza con tener el dispositivo.
      publicKey.userVerification = 'required';
      const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
      if (!credential) return setError(FAILED);
      proof.current.value = JSON.stringify({ challengeId: start.challengeId, credential: credential.toJSON() });
      // React arma el FormData dentro del submit: después se vacía, así un reintento con código no manda una firma vieja.
      form.requestSubmit();
      proof.current.value = '';
    } catch (e) {
      // NotAllowedError: cerró el cartel del navegador o lo dejó vencer. No es un error para mostrar.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) setError(FAILED);
    } finally {
      code.disabled = false;
      setPending(false);
    }
  }

  return (
    <div className="grid content-start gap-1.5">
      <input ref={proof} type="hidden" name="llave" defaultValue="" />
      {/* aria-disabled y no disabled: al cancelar, el foco del teclado sigue en el botón. */}
      <Button
        type="button"
        variant="outline"
        onClick={onClick}
        aria-disabled={pending}
        className="h-10 w-fit rounded-full bg-card px-4 aria-disabled:opacity-50"
      >
        O confirmá con tu llave de acceso
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
