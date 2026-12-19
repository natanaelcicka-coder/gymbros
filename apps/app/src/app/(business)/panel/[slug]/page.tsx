import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Banknote, ChevronRight, ScanLine, Search, TrendingDown, UserPlus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';
import { HomeDashboard } from './home-dashboard';

export const metadata: Metadata = { title: 'Inicio' };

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
  const hasActivity = Boolean(members.count || checkins.data?.length);
  const quick = QUICK.filter(
    (item) =>
      item.roles.includes(gym.role) &&
      !(hasActivity && desk && (item.href === '/socios' || item.href === '/cobros/registrar')),
  );

  const steps = [
    { label: 'Crear tu primer plan (mensual, semanal o por días).', href: '/planes', done: (plans.count ?? 0) > 0 },
    { label: 'Cargar socios de a uno o con una planilla.', href: '/socios', done: (members.count ?? 0) > 0 },
    {
      label: 'Invitá a tus socios con el QR del gimnasio.',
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
    <div className="grid grid-cols-1 gap-4 md:gap-6">
      {/* Solo en el celular: saludo, check-in y accesos arriba del tablero (el tablero esconde los suyos debajo de md). */}
      <section aria-label="Accesos rápidos" className="grid gap-3 md:hidden">
        <div>
          <h1 className="text-2xl font-black tracking-tight">
            {greeting}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          {!hasActivity && <p className="mt-1 text-sm text-muted-foreground">¿Qué hacemos hoy en {gym.gym_name}?</p>}
        </div>
        {desk && (
          <Link
            href={`/panel/${slug}/checkin`}
            className="flex min-h-16 items-center gap-3 rounded-2xl bg-brand p-3 text-brand-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-foreground text-brand">
              <ScanLine aria-hidden className="size-6" />
            </span>
            <span className="grid flex-1">
              <span className="text-lg font-bold">Abrir el check-in</span>
              <span className="text-sm opacity-80">Mostrá el QR en recepción</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </Link>
        )}
        <ul className="grid auto-cols-fr grid-flow-col gap-2">
          {quick.map((item) => (
            <li key={item.href}>
              <Link
                href={`/panel/${slug}${item.href}`}
                className={`flex h-full items-center justify-center gap-1.5 rounded-2xl border bg-card px-1 py-2 text-center font-semibold leading-tight hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${hasActivity ? 'min-h-12 text-sm' : 'min-h-20 flex-col text-xs'}`}
              >
                <span
                  className={`flex size-9 items-center justify-center rounded-xl ${item.href === '/cobros/registrar' ? 'bg-brand text-brand-foreground' : 'bg-accent text-accent-foreground'}`}
                >
                  <item.icon aria-hidden className="size-5" />
                </span>
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Con Suspense, las lecturas del tablero no frenan el saludo ni los accesos; en el celular, un bloque marca la carga. */}
      <Suspense
        fallback={<div aria-hidden className="h-40 rounded-2xl border bg-card motion-safe:animate-pulse md:hidden" />}
      >
        <HomeDashboard
          gymId={gym.gym_id}
          gymName={gym.gym_name}
          role={gym.role}
          slug={slug}
          firstName={firstName}
          steps={steps}
          hasActivity={hasActivity}
        />
      </Suspense>
    </div>
  );
}
