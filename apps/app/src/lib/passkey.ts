import type { SupabaseClient } from '@supabase/supabase-js';

type Auth = SupabaseClient['auth'];
type Failure = { code?: string; name?: string };

// Sin código: passkeyError lo muestra como falla genérica.
const EMPTY = { data: null, error: {} as Failure };

// Los atajos de auth-js (signInWithPasskey, registerPasskey) usan las opciones de Auth tal cual, y Auth no pide
// PIN ni huella. Acá se hacen los mismos tres pasos con `userVerification: 'required'`, como en la Admin.
// atajo: lo exige el navegador, no un servidor (la App habla directo con Supabase Auth, que no mira el bit UV); controlarlo del lado del servidor pide pasar el ingreso por Route Handlers.
// atajo: sin la conversión nativa (Safari anterior a 18.4) se usa el atajo de auth-js, que convierte a mano pero deja el PIN o la huella a criterio del dispositivo; sacarlo cuando esos navegadores ya no se usen.

/** Entra con una llave de acceso pidiendo PIN o huella. Si el usuario cierra el cartel, lanza NotAllowedError. */
export async function signInWithPasskey(auth: Auth) {
  if (typeof PublicKeyCredential.parseRequestOptionsFromJSON !== 'function') return auth.signInWithPasskey();
  const start = await auth.passkey.startAuthentication();
  if (start.error) return { data: null, error: start.error as Failure };

  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(
    start.data.options as PublicKeyCredentialRequestOptionsJSON,
  );
  publicKey.userVerification = 'required';
  const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!credential) return EMPTY;

  return auth.passkey.verifyAuthentication({ challengeId: start.data.challenge_id, credential: credential.toJSON() });
}

/** Agrega una llave a la cuenta de la sesión, pidiendo PIN o huella. Devuelve la llave creada. */
export async function registerPasskey(auth: Auth) {
  if (typeof PublicKeyCredential.parseCreationOptionsFromJSON !== 'function') return auth.registerPasskey();
  const start = await auth.passkey.startRegistration();
  if (start.error) return { data: null, error: start.error as Failure };

  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(
    start.data.options as PublicKeyCredentialCreationOptionsJSON,
  );
  // Se suma a lo que pida Auth, nunca se afloja.
  publicKey.authenticatorSelection = { ...publicKey.authenticatorSelection, userVerification: 'required' };
  const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!credential) return EMPTY;

  return auth.passkey.verifyRegistration({ challengeId: start.data.challenge_id, credential: credential.toJSON() });
}
