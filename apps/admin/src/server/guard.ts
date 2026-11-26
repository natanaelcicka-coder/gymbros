import 'server-only';
import type { Workspace } from '@gymbros/core';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

/**
 * Puerta de la Admin: sesión + rol de plataforma + MFA. Si falta cualquiera, 404
 * (no 403): la Admin no confirma que exista para quien no es del equipo.
 */
// cache(): el layout y la página la llaman en el mismo pedido; así my_workspaces corre una sola vez.
export const requirePlatformStaff = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_workspaces');
  // Una base caída no es "no sos del equipo": cae en error.tsx (y Sentry) en vez de un 404 que confunde.
  if (error) throw new Error(`my_workspaces failed: ${error.code}`);
  const workspace = data as unknown as Workspace | null;

  if (!workspace?.platform_role) notFound();
  if (workspace.aal !== 'aal2') notFound();

  return { workspace, platformRole: workspace.platform_role, supabase };
});
