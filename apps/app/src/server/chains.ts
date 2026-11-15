import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

// Formas de lo que devuelven las RPC de cadenas (20261203000001). Montos como string: las cuentas las hace Postgres.

export type ChainRole = 'holder' | 'owner' | 'supervisor';

export type MyChain = {
  chain_id: string;
  name: string;
  role: ChainRole;
  all_gyms: boolean;
  home_gym_id: string;
  writable: boolean;
  mfa_ok: boolean;
  mfa_required_from: string;
  gym_count: number;
};

export type ChainGym = {
  gym_id: string;
  name: string;
  slug: string;
  plan_code: string | null;
  share_level: 'members' | 'members_money';
  active_members: number;
  is_home: boolean;
  joined_at: string;
  is_my_gym: boolean;
};

export type ChainDetail = {
  chain_id: string;
  name: string;
  status: string;
  home_gym_id: string;
  created_at: string;
  role: ChainRole;
  all_gyms: boolean;
  writable: boolean;
  gyms: ChainGym[];
  staff:
    | {
        user_id: string;
        display_name: string | null;
        role: ChainRole;
        all_gyms: boolean;
        gym_ids: string[];
        created_at: string;
      }[]
    | null;
  staff_invites:
    | {
        invite_id: string;
        email_hint: string;
        role: ChainRole;
        all_gyms: boolean;
        expires_at: string;
        created_at: string;
      }[]
    | null;
  gym_invites: { invite_id: string; gym_name: string; slug: string; created_at: string }[] | null;
  /** Gimnasios propios que se pueden sumar (dueño, plan pago, en ninguna cadena). null si no administra. */
  addable_gyms: { gym_id: string; name: string }[] | null;
};

type Money = {
  collected: string | null;
  collected_by_method: Record<string, string> | null;
  invoiced: string | null;
  pending_total: string | null;
  overdue_total: string | null;
};

type Counts = {
  active_members: number;
  new_members: number;
  ended_memberships: number;
  checkins: number;
  overdue_members: number;
};

export type ChainReportRow = Counts &
  Money & {
    gym_id: string;
    name: string;
    slug: string;
    share_level: 'members' | 'members_money';
    money_shared: boolean;
    overdue_rate: string | null;
  };

export type ChainReport = {
  from: string;
  to: string;
  role: ChainRole;
  gyms: ChainReportRow[];
  totals: Counts & Money & { gym_count: number; money_gym_count: number };
};

/** Cadenas activas de la persona logueada. [] si no tiene o si la RPC falla (la página de la cadena vuelve a chequear). */
export const getMyChains = cache(async (): Promise<MyChain[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('my_chains');
  if (error) return [];
  return (data as unknown as MyChain[] | null) ?? [];
});

/** La cadena con sus gimnasios visibles; null si no tiene rol (FORBIDDEN) o le falta el segundo factor. */
export const getChain = cache(async (chainId: string): Promise<ChainDetail | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_chain', { p_chain_id: chainId });
  if (error) return null;
  return (data as unknown as ChainDetail | null) ?? null;
});
