import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { GymBar } from '@/components/gym-bar';
import { KeepScreenOn } from '@/components/keep-screen-on';
import { MemberCard } from '@/components/member-card';
import { getActiveGym } from '@/server/active-gym';
import { getMyMemberCard } from '@/server/member-card';

export const metadata: Metadata = { title: 'Carnet' };

export default async function CarnetPage() {
  const { gyms, active } = await getActiveGym();
  if (!active) redirect('/inicio');
  const card = await getMyMemberCard(active.gym_id);

  return (
    <>
      {/* La barra va en modo destacado: la recepción tiene que ver de un vistazo de qué gimnasio es el carnet. */}
      <GymBar gyms={gyms} active={active} next="/carnet" prominent />
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-5">
        <h1 className="sr-only">Carnet de {active.gym_name}</h1>
        {card ? (
          <>
            <KeepScreenOn />
            <MemberCard card={card} />
          </>
        ) : (
          <p role="alert" className="rounded-2xl border bg-card px-5 py-4 text-sm leading-relaxed">
            No pudimos cargar tu carnet. Probá de nuevo en un rato.
          </p>
        )}
        <Link
          href="/inicio"
          className="flex min-h-11 w-fit items-center gap-1 rounded-full border bg-background px-4 text-sm font-semibold hover:bg-accent"
        >
          <ChevronLeft aria-hidden className="size-4" />
          Volver
        </Link>
      </main>
    </>
  );
}
