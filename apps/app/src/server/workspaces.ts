import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { Workspace } from '@gymbros/core';
import type { GymAccess } from '@/lib/saas-plan';
import { createClient } from '@/lib/supabase/server';

/** Perfil, MFA y gimnasios de la persona logueada. Decide a dónde va después de entrar. */
// cache: layouts y página lo piden en el mismo render; así va una sola vez a Supabase.
export const getWorkspaces = cache(async (): Promise<Workspace | null> => {
  const supabase = await createClient();
  // Sin sesión es null (va al login); una falla de la RPC no puede leerse como "sin perfil".
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return null;
  const { data, error } = await supabase.rpc('my_workspaces');
  if (error) throw new Error(`my_workspaces failed: ${error.code}`);
  return (data as unknown as Workspace) ?? null;
});

/** Plan, prueba, descuento y bloqueo del gimnasio (my_gym_access). null si la RPC falla. */
export const getGymAccess = cache(async (gymId: string): Promise<GymAccess | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc('my_gym_access', { p_gym_id: gymId });
  return (data as unknown as GymAccess | null) ?? null;
});

/** false si el gimnasio está suspendido o en solo lectura por exceso: se ve, pero no se carga nada. */
export const getGymWritable = cache(async (gymId: string): Promise<boolean> => {
  return (await getGymAccess(gymId))?.writable !== false;
});

/** Puerta de las pantallas a las que se llega por un link (invitaciones, gimnasio nuevo): sesión y onboarding hechos. */
export async function requireProfile(next: string): Promise<Workspace> {
  const workspace = await getWorkspaces();
  if (!workspace) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!workspace.has_profile) redirect(`/onboarding?next=${encodeURIComponent(next)}`);
  return workspace;
}
