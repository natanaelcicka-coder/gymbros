import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Primeros pasos' };

export default async function GymHomePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) notFound();

  const supabase = await createClient();
  const count = { count: 'exact', head: true } as const;
  const [plans, members, info, checkins, joinRequests, linkedMembers] = await Promise.all([
    supabase.from('gym_plans').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gym_members').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gyms').select('payment_instructions').eq('id', gym.gym_id).maybeSingle(),
    supabase.from('checkins').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gym_join_requests').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gym_members').select('id', count).eq('gym_id', gym.gym_id).not('user_id', 'is', null),
  ]);

  const steps = [
    { label: 'Crear tu primer plan (mensual, semanal o por días).', href: '/planes', done: (plans.count ?? 0) > 0 },
    { label: 'Cargar socios de a uno o con una planilla.', href: '/socios', done: (members.count ?? 0) > 0 },
    {
      label: 'Invitá a tus socios con el QR o por WhatsApp.',
      href: '/sumar-socios',
      done: (joinRequests.count ?? 0) > 0 || (linkedMembers.count ?? 0) > 0,
    },
    {
      label: 'Contar cómo te pagan: alias o CBU.',
      href: '/configuracion',
      done: Boolean(info.data?.payment_instructions?.trim()),
    },
    {
      label: 'Poner el QR de check-in en una tablet de la recepción.',
      href: '/checkin',
      done: (checkins.count ?? 0) > 0,
    },
  ];

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">Primeros pasos</h1>
        <p className="text-sm text-muted-foreground">
          Un gimnasio vacío no sirve: hagamos <span className="text-highlight">lo mínimo para cobrar</span>.
        </p>
      </div>

      <ol className="grid gap-2">
        {steps.map((step, index) => (
          <li key={step.label}>
            <Link
              href={`/panel/${slug}${step.href}`}
              className="flex items-center gap-3 rounded-2xl border bg-card p-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {step.done ? (
                <CheckCircle2 aria-hidden className="size-8 shrink-0 text-success" />
              ) : (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-brand-foreground">
                  {index + 1}
                </span>
              )}
              <span className={`text-sm ${step.done ? 'text-muted-foreground line-through' : ''}`}>{step.label}</span>
              <span className="ml-auto text-xs font-medium">{step.done ? 'Listo' : 'Pendiente'}</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
