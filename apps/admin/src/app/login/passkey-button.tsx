'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button } from '@gymbros/ui';

const FAILED = 'No pudimos entrar con la llave de acceso. Probá de nuevo o entrá con tu contraseña.';
const subscribe = () => () => {};

type Reply = { error?: string; challengeId?: string; options?: PublicKeyCredentialRequestOptionsJSON };

async function post(path: string, body: unknown = {}) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { ok: response.ok, data: (await response.json()) as Reply };
}

/** Hace el ingreso completo contra los Route Handlers. Devuelve el mensaje de error, o null si entró. */
async function signIn(): Promise<string | null> {
  if (typeof PublicKeyCredential.parseRequestOptionsFromJSON !== 'function') {
    return 'Tu navegador no soporta llaves de acceso.';
  }
  const start = await post('/auth/passkey/start');
  if (!start.ok || !start.data.options) return start.data.error ?? FAILED;

  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(start.data.options);
  // La llave reemplaza a la contraseña: se pide PIN o huella, no alcanza con tener el dispositivo.
  publicKey.userVerification = 'required';
  const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!credential) return FAILED;

  const verify = await post('/auth/passkey/verify', {
    challengeId: start.data.challengeId,
    credential: credential.toJSON(),
  });
  return verify.ok ? null : (verify.data.error ?? FAILED);
}

export function PasskeyButton() {
  // En el servidor y en navegadores sin WebAuthn no se dibuja nada.
  const supported = useSyncExternalStore(
    subscribe,
    () => 'PublicKeyCredential' in window,
    () => false,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!supported) return null;

  async function onClick() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const message = await signIn();
      // Entró con sesión aal1: el proxy lo lleva de /gimnasios a /mfa. El botón queda apagado hasta que navega.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- carga completa: nada de lo que el router guardó antes de entrar
      if (message === null) return window.location.assign('/gimnasios');
      setError(message);
    } catch (e) {
      // NotAllowedError: cerró el cartel del navegador o lo dejó vencer. No es un error para mostrar.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) setError(FAILED);
    }
    setPending(false);
  }

  return (
    <div className="grid gap-3 border-t border-white/10 pt-4">
      {/* aria-disabled y no disabled: al cancelar, el foco del teclado sigue en el botón. */}
      <Button
        type="button"
        variant="outline"
        onClick={onClick}
        aria-disabled={pending}
        className="aria-disabled:opacity-50"
      >
        Entrar con llave de acceso
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs leading-relaxed text-white/60">
        Después igual te pedimos el código del segundo factor. La llave se agrega acá adentro, en Configuración.
      </p>
    </div>
  );
}
