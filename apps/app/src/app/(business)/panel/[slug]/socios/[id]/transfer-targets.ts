import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;
type MyChain = { chain_id: string; role: string; writable: boolean; mfa_ok: boolean };
export type TransferTarget = { gym_id: string; name: string };
export type PendingTransfer = { transfer_id: string; to_gym_id: string; to_gym_name: string };

/**
 * Gimnasios de la cadena a los que se puede pasar un socio de este gimnasio: hace falta ser titular o dueño de una
 * cadena (con MFA al día y en un plan que la deje modificar) que incluya este gimnasio. Vacío si no se puede.
 * El rol en el gimnasio (dueño o recepción) lo mira la ficha, y la RPC lo vuelve a validar todo.
 */
export async function transferTargets(supabase: Supabase, gymId: string): Promise<TransferTarget[]> {
  const { data } = await supabase.rpc('my_chains');
  const chains = ((data ?? []) as unknown as MyChain[]).filter(
    (c) => (c.role === 'holder' || c.role === 'owner') && c.writable && c.mfa_ok,
  );
  // Un gimnasio está en una sola cadena: la primera que lo incluye es la suya.
  for (const chain of chains) {
    const { data: detail } = await supabase.rpc('get_chain', { p_chain_id: chain.chain_id });
    const gyms = (detail as unknown as { gyms?: TransferTarget[] } | null)?.gyms ?? [];
    if (gyms.some((g) => g.gym_id === gymId)) {
      return gyms.filter((g) => g.gym_id !== gymId).map(({ gym_id, name }) => ({ gym_id, name }));
    }
  }
  return [];
}

/** El pase que espera la respuesta del socio, para mostrarlo y poder cancelarlo al volver a la ficha. null si no hay. */
export async function pendingTransferOf(
  supabase: Supabase,
  gymId: string,
  memberId: string,
): Promise<PendingTransfer | null> {
  const { data } = await supabase.rpc('member_pending_transfer', { p_gym_id: gymId, p_member_id: memberId });
  return (data as unknown as PendingTransfer | null) ?? null;
}
