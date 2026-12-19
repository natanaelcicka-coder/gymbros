import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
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
        <p className="text-sm text-muted-foreground">Nadie con el plan al día lleva {days} días sin venir.</p>
      ) : (
        <>
          {/* En el celular, filas que llevan a la ficha; el teléfono queda ahí, detrás del "ver completo" auditado. */}
          <ul className="grid gap-2 md:hidden">
            {members.map((member) => (
              <li key={member.gym_member_id}>
                <Link
                  href={`/panel/${slug}/socios/${member.gym_member_id}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-4 py-2 text-card-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-semibold">{member.display_name}</span>
                    <span className="text-xs text-muted-foreground">
                      {member.plan_name ?? 'Sin plan'} ·{' '}
                      {member.last_checkin_at
                        ? `Última visita ${formatDate(gymToday(new Date(member.last_checkin_at)))}`
                        : 'Nunca vino'}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden md:block">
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
          </div>
        </>
      )}
    </div>
  );
}
