import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Banknote, CheckCircle2, ChevronRight, ScanLine, Search, TrendingDown, UserPlus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Primeros pasos' };

// Accesos de mostrador del celular; las páginas y las RPC vuelven a chequear el rol.
const QUICK = [
  { href: '/cobros/registrar', label: 'Cobrar', icon: Banknote, roles: ['owner', 'reception'] },
  { href: '/socios', label: 'Buscar socio', icon: Search, roles: ['owner', 'reception', 'trainer'] },
  { href: '/sumar-socios', label: 'Sumar socios', icon: UserPlus, roles: ['owner', 'reception'] },
  { href: '/en-riesgo', label: 'En riesgo', icon: TrendingDown, roles: ['owner', 'reception'] },
];

const HOUR = new Intl.DateTimeFormat('es-AR', {
  hour: 'numeric',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

export default async function GymHomePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) notFound();

  const supabase = await createClient();
  const count = { count: 'exact', head: true } as const;
  const [plans, members, info, checkins, joinRequests, linkedMembers, profile] = await Promise.all([
    supabase.from('gym_plans').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gym_members').select('id', count).eq('gym_id', gym.gym_id),
    supabase.from('gyms').select('payment_instructions').eq('id', gym.gym_id).maybeSingle(),
    // Solo importa si hay alguno: contar todos los ingresos recorre la tabla entera (y su RLS) en cada inicio.
    supabase.from('checkins').select('id').eq('gym_id', gym.gym_id).limit(1),
    supabase.from('gym_join_requests').select('id').eq('gym_id', gym.gym_id).limit(1),
    supabase.from('gym_members').select('id', count).eq('gym_id', gym.gym_id).not('user_id', 'is', null),
    // Para el saludo: una fila por clave primaria, en paralelo con el resto.
    workspace?.user_id
      ? supabase.from('profiles').select('display_name').eq('user_id', workspace.user_id).maybeSingle()
      : null,
  ]);

  const firstName = profile?.data?.display_name?.trim().split(/\s+/)[0];
  const hour = Number(HOUR.format(new Date()));
  const greeting = hour < 13 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  const desk = gym.role === 'owner' || gym.role === 'reception';
  const quick = QUICK.filter((item) => item.roles.includes(gym.role));

  const steps = [
    { label: 'Crear tu primer plan (mensual, semanal o por días).', href: '/planes', done: (plans.count ?? 0) > 0 },
    { label: 'Cargar socios de a uno o con una planilla.', href: '/socios', done: (members.count ?? 0) > 0 },
    {
      label: 'Invitá a tus socios con el QR o por WhatsApp.',
      href: '/sumar-socios',
      done: (joinRequests.data?.length ?? 0) > 0 || (linkedMembers.count ?? 0) > 0,
    },
    {
      label: 'Contar cómo te pagan: alias o CBU.',
      href: '/configuracion',
      done: Boolean(info.data?.payment_instructions?.trim()),
    },
    {
      label: 'Poner el QR de check-in en una tablet de la recepción.',
      href: '/checkin',
      done: (checkins.data?.length ?? 0) > 0,
    },
  ];

  return (
    <div className="grid gap-6">
      {/* Solo en el celular: el escritorio sigue igual que antes. */}
      <section aria-label="Accesos rápidos" className="grid gap-4 md:hidden">
        <p className="text-2xl font-bold">
          {greeting}
          {firstName ? `, ${firstName}` : ''}
        </p>
        {desk && (
          <Link
            href={`/panel/${slug}/checkin`}
            className="flex min-h-24 items-center gap-4 rounded-3xl bg-brand p-5 text-brand-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-foreground text-brand">
              <ScanLine aria-hidden className="size-6" />
            </span>
            <span className="grid flex-1">
              <span className="text-lg font-bold">Abrir el check-in</span>
              <span className="text-sm opacity-80">El QR para que los socios registren su ingreso</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </Link>
        )}
        <ul className="grid grid-cols-2 gap-3">
          {quick.map((item) => (
            <li key={item.href}>
              <Link
                href={`/panel/${slug}${item.href}`}
                className="flex min-h-24 flex-col justify-between gap-3 rounded-2xl border bg-card p-4 font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <item.icon aria-hidden className="size-5" />
                </span>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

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
