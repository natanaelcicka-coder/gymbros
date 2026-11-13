import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate, gymToday } from '@gymbros/core';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Socios en riesgo' };

type AtRisk = {
  gym_member_id: string;
  display_name: string;
  phone_hint: string | null;
  plan_name: string | null;
  last_checkin_at: string | null;
};

export default async function AtRiskPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const supabase = await createClient();
  const { data: settings } = await supabase
    .from('gym_settings')
    .select('inactivity_alert_days')
    .eq('gym_id', gym.gym_id)
    .maybeSingle();
  const days = settings?.inactivity_alert_days ?? 10;

  const { data, error } = await supabase.rpc('list_at_risk', { p_gym_id: gym.gym_id, p_days: days });
  const members = (data as unknown as AtRisk[] | null) ?? [];

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Socios en riesgo</h1>
        <p className="text-sm text-muted-foreground">
          Con el plan al día pero sin venir hace {days} días o más. Un llamado a tiempo evita una baja.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer la lista. Probá de nuevo.
        </p>
      ) : members.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nadie lleva {days} días sin venir.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Socio</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Última visita</TableHead>
              <TableHead>Teléfono</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((member) => (
              <TableRow key={member.gym_member_id}>
                <TableCell>
                  <Link className="underline" href={`/panel/${slug}/socios/${member.gym_member_id}`}>
                    {member.display_name}
                  </Link>
                </TableCell>
                <TableCell>{member.plan_name ?? '—'}</TableCell>
                <TableCell>
                  {member.last_checkin_at ? formatDate(gymToday(new Date(member.last_checkin_at))) : 'nunca vino'}
                </TableCell>
                <TableCell>{member.phone_hint ? `•••• ${member.phone_hint}` : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
