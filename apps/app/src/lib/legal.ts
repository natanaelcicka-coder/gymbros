// Las versiones de los textos legales se guardan con la aceptación (07: las define el dueño).
export const TERMS_VERSION = process.env.TERMS_VERSION ?? '2026-11-01';
export const PRIVACY_VERSION = process.env.PRIVACY_VERSION ?? '2026-11-01';

/** ¿Aceptó estas mismas versiones al crear la cuenta? (queda en user_metadata desde el signup). */
export function acceptedAtSignup(metadata: unknown): boolean {
  const meta = (metadata ?? {}) as Record<string, unknown>;
  return meta.terms_version === TERMS_VERSION && meta.privacy_version === PRIVACY_VERSION;
}
