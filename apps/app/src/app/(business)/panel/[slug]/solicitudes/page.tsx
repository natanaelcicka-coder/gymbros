import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { GymJoinQr, JoinRequestRow } from './request-forms';

export const metadata: Metadata = { title: 'Solicitudes' };

type Request = { id: string; display_name: string; phone_hint: string | null; created_at: string };
type Suggestion = { gym_member_id: string; display_name: string };

export default async function JoinRequestsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const [requests, unlinked] = await Promise.all([
    supabase
      .from('gym_join_requests')
      .select('id, display_name, phone_hint, created_at')
      .eq('gym_id', gym.gym_id)
      .eq('status', 'pending')
      .order('created_at'),
    supabase
      .from('gym_members')
      .select('id, display_name')
      .eq('gym_id', gym.gym_id)
      .eq('status', 'active')
      .is('user_id', null)
      .order('display_name')
      .limit(50),
  ]);

  const pending = (requests.data ?? []) as Request[];
  const candidates: Suggestion[] = (unlinked.data ?? []).map((m) => ({
    gym_member_id: m.id,
    display_name: m.display_name,
  }));

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Solicitudes</h1>
        <p className="text-sm text-muted-foreground">
          Quienes escanearon el QR del gimnasio y pidieron ingresar. Vinculalos a su ficha si ya estaba cargada.
        </p>
      </div>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Pendientes ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay solicitudes esperando.</p>
        ) : (
          <ul className="grid gap-2">
            {pending.map((request) => (
              <JoinRequestRow
                key={request.id}
                gymId={gym.gym_id}
                slug={slug}
                requestId={request.id}
                name={request.display_name}
                phoneHint={request.phone_hint}
                suggestions={candidates}
              />
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">QR del gimnasio</h2>
        <GymJoinQr gymId={gym.gym_id} slug={slug} />
      </section>
    </div>
  );
}
