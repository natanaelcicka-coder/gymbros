import 'server-only';
import { gymToday, monthsBefore } from '@gymbros/core';
import { gymLogoUrl } from '@/lib/gym-logo';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export type AthleteInvoice = {
  invoice_id: string;
  gym_id: string;
  gym_member_id: string;
  period_start: string;
  due_date: string;
  amount: string;
  adjustments: string;
  balance: string;
  status: string;
};

export type AthleteGym = {
  gym_id: string;
  gym_name: string;
  slug: string;
  logo_url: string | null;
  gym_member_id: string;
  payment_instructions: string | null;
  invoices: AthleteInvoice[];
};

/** Lo que ve el deportista: sus gimnasios y sus cuotas. El RLS ya limita a lo suyo. `invoices: false` en las pantallas que no las muestran (Carnet). */
export async function getMyGyms({ invoices: withInvoices = true } = {}): Promise<AthleteGym[]> {
  const workspace = await getWorkspaces();
  const memberships = workspace?.memberships ?? [];
  if (memberships.length === 0) return [];

  const supabase = await createClient();
  const [{ data: gyms, error: gymsError }, { data: invoices, error: invoicesError }] = await Promise.all([
    supabase
      .from('gyms')
      .select('id, name, slug, logo_path, payment_instructions')
      .in(
        'id',
        memberships.map((m) => m.gym_id),
      ),
    withInvoices
      ? supabase
          .from('invoice_balances')
          .select('invoice_id, gym_id, gym_member_id, period_start, due_date, amount, adjustments, balance, status')
          .in(
            'gym_member_id',
            memberships.map((m) => m.gym_member_id),
          )
          // La base corta en 1.000 filas y vienen de la más vieja: con años de historia se perdían las que debe.
          // atajo: lo que debe y el último año; para ver más atrás, paginar el historial.
          .or(`status.in.(open,partial),due_date.gte.${monthsBefore(gymToday(), 12)}`)
          .order('due_date')
      : { data: [], error: null },
  ]);
  // Una lectura fallida no puede verse como "sin cuotas pendientes": va a error.tsx. Solo el código, sin datos.
  const error = gymsError ?? invoicesError;
  if (error) throw new Error(`getMyGyms failed: ${error.code}`);

  return memberships.map((membership) => {
    const gym = (gyms ?? []).find((g) => g.id === membership.gym_id);
    return {
      gym_id: membership.gym_id,
      gym_name: membership.gym_name,
      slug: membership.slug,
      logo_url: gymLogoUrl(gym?.logo_path),
      gym_member_id: membership.gym_member_id,
      payment_instructions: gym?.payment_instructions ?? null,
      invoices: ((invoices ?? []) as unknown as AthleteInvoice[]).filter(
        (i) => i.gym_member_id === membership.gym_member_id,
      ),
    };
  });
}

export const openInvoices = (gym: AthleteGym) =>
  gym.invoices.filter((i) => i.status === 'open' || i.status === 'partial');

export const nextInvoice = (gym: AthleteGym) => openInvoices(gym)[0] ?? null;
