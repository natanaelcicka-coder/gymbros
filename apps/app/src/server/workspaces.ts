import 'server-only';
import { redirect } from 'next/navigation';
import type { Workspace } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';

/** Perfil, MFA y gimnasios de la persona logueada. Decide a dónde va después de entrar. */
export async function getWorkspaces(): Promise<Workspace | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_workspaces');
  if (error || !data) return null;
  return data as unknown as Workspace;
}

/** Puerta de las pantallas a las que se llega por un link (invitaciones, gimnasio nuevo): sesión y onboarding hechos. */
export async function requireProfile(next: string): Promise<Workspace> {
  const workspace = await getWorkspaces();
  if (!workspace) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!workspace.has_profile) redirect(`/onboarding?next=${encodeURIComponent(next)}`);
  return workspace;
}
