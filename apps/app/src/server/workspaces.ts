import "server-only";
import type { Workspace } from "@gymbros/core";
import { createClient } from "@/lib/supabase/server";

/** Perfil, MFA y gimnasios de la persona logueada. Decide a dónde va después de entrar. */
export async function getWorkspaces(): Promise<Workspace | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_workspaces");
  if (error || !data) return null;
  return data as unknown as Workspace;
}
