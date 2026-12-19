import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { UsageBar } from '@/components/usage-bar';
import { atLimit, overLimit } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getWorkspaces } from '@/server/workspaces';
import { InviteStaffForm, PendingInviteRow, StaffRow } from './staff-forms';

export const metadata: Metadata = { title: 'Equipo' };

export default async function StaffPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const supabase = await createClient();
  const [staff, invites, plan] = await Promise.all([
    supabase.from('gym_staff').select('id, user_id, role').eq('gym_id', gym.gym_id).eq('status', 'active'),
    supabase
      .from('gym_staff_invites')
      .select('id, role, email_hint, expires_at')
      .eq('gym_id', gym.gym_id)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
    getGymPlan(gym.gym_id),
  ]);
  const seats = plan?.limits.staff;
  const planName = plan?.plan_name ?? '';
  const full = seats ? atLimit(seats.used, seats.max) : false;
  // Bajó de plan (o terminó la prueba) con más equipo: quedan todos, pero no se suma a nadie (13/12/2026).
  const over = seats ? overLimit(seats.used, seats.max) : false;

  const userIds = (staff.data ?? []).map((s) => s.user_id);
  const profiles = userIds.length
    ? await supabase.from('profiles').select('user_id, display_name').in('user_id', userIds)
    : { data: [] as { user_id: string; display_name: string }[] };
  const nameOf = new Map((profiles.data ?? []).map((p) => [p.user_id, p.display_name]));

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Equipo</h1>
        <p className="text-sm text-muted-foreground">
          Cada persona entra con su propia cuenta. La verificación en dos pasos es obligatoria a los 14 días del alta o
          desde que la active, si lo hace antes.
        </p>
      </div>

      {seats && (
        <div className="grid max-w-md gap-2 text-sm">
          <span>
            {seats.max === null
              ? `${seats.used} ${seats.used === 1 ? 'persona' : 'personas'} · sin tope`
              : `${seats.used} de ${seats.max} personas del equipo (cuentan las invitaciones pendientes)`}
          </span>
          <UsageBar
            used={seats.used}
            max={seats.max}
            label="Personas del equipo contra el límite del plan"
            nearText={`Estás cerca del límite de ${seats.max} personas del plan ${planName}.`}
            overText={`Tenés más personas en el equipo de las que permite el plan ${planName}.`}
          />
        </div>
      )}

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Con acceso</h2>
        <ul className="grid gap-2">
          {(staff.data ?? []).map((member) => (
            <StaffRow
              key={member.id}
              gymId={gym.gym_id}
              slug={slug}
              staffId={member.id}
              name={nameOf.get(member.user_id) ?? 'Sin nombre'}
              role={member.role}
              isSelf={member.user_id === workspace?.user_id}
            />
          ))}
        </ul>
      </section>

      {(invites.data ?? []).length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-lg font-medium">Invitaciones pendientes</h2>
          <ul className="grid gap-2">
            {(invites.data ?? []).map((invite) => (
              <PendingInviteRow
                key={invite.id}
                gymId={gym.gym_id}
                slug={slug}
                inviteId={invite.id}
                hint={invite.email_hint}
                role={invite.role}
              />
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-2">
        <h2 className="text-lg font-medium">Invitar a alguien</h2>
        <InviteStaffForm
          gymId={gym.gym_id}
          slug={slug}
          limitText={
            over
              ? `Tenés ${seats?.used} de ${seats?.max} lugares de tu plan. Para sumar a alguien más, sacá a alguien o subí de plan.`
              : full
                ? `Llegaste al límite de ${seats?.max} personas del equipo del plan ${planName}. Elegí un plan más grande para sumar más.`
                : null
          }
        />
      </section>
    </div>
  );
}
