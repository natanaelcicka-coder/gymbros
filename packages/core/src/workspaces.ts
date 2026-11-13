// A dónde va cada persona después de entrar. Es una decisión de producto (02 §5.3),
// así que vive en un solo lugar y tiene test.
export type Workspace = {
  user_id: string | null;
  aal: string;
  has_profile: boolean;
  has_phone: boolean;
  /** Ya activó un factor verificado: desde ahí siempre entra al panel con el código. */
  has_mfa: boolean;
  platform_role: string | null;
  /** mfa_ok: esta sesión alcanza para ese gimnasio (aal2, o sin haber activado nunca un factor y dentro de los 14 días de gracia). */
  staff: { gym_id: string; gym_name: string; slug: string; role: string; mfa_required_from: string; mfa_ok: boolean }[];
  memberships: {
    gym_id: string;
    gym_name: string;
    slug: string;
    gym_member_id: string;
  }[];
};

/** El staff tiene que pasar por el segundo factor: lo activó y la sesión es aal1, o algún gimnasio ya pasó la gracia. */
export function needsMfa(workspace: Workspace): boolean {
  return workspace.staff.some((gym) => !gym.mfa_ok);
}

/** Días (redondeados para arriba) hasta que el segundo factor pasa a ser obligatorio en un gimnasio. */
export function mfaDaysLeft(requiredFrom: string, now: Date = new Date()): number {
  return Math.ceil((Date.parse(requiredFrom) - now.getTime()) / 86_400_000);
}

export function homeFor(workspace: Workspace | null): string {
  if (!workspace || !workspace.has_profile) return '/onboarding';
  if (workspace.staff.length > 0) return needsMfa(workspace) ? '/seguridad/mfa' : '/panel';
  return '/inicio';
}
