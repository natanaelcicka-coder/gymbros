import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatMoney } from '@gymbros/core';
import { MemberCard } from '@/components/member-card';
import { getMyGyms, nextInvoice } from '@/server/athlete';
import { getMyMemberCard } from '@/server/member-card';

export const metadata: Metadata = { title: 'Inicio' };

export default async function InicioPage() {
  const gyms = await getMyGyms();

  if (gyms.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
        <p className="text-sm text-muted-foreground">
          Pedile a tu gimnasio el link o el QR para vincularte, o buscalo por su nombre. Cuando te acepten, acá vas a
          ver tus cuotas y tu check-in.
        </p>
        <Link className="w-fit rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" href="/buscar">
          Buscar mi gimnasio
        </Link>
      </main>
    );
  }

  const cards = await Promise.all(gyms.map((gym) => getMyMemberCard(gym.gym_id)));

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Tu gimnasio</h1>
      <ul className="grid gap-5">
        {gyms.map((gym, index) => {
          const next = nextInvoice(gym);
          const card = cards[index];
          return (
            <li key={gym.gym_member_id} className="grid gap-2">
              {/* T63: un carnet por gimnasio. El link va abajo: el carnet tiene sus propios controles. */}
              {card && <MemberCard card={card} />}
              <Link className="grid gap-1 rounded-lg border p-4 hover:bg-accent" href={`/g/${gym.slug}`}>
                {!card && <span className="font-medium">{gym.gym_name}</span>}
                {next ? (
                  <span className="text-sm">
                    Cuota del {formatDate(next.period_start)} · vence {formatDate(next.due_date)} ·{' '}
                    {formatMoney(next.balance)}
                  </span>
                ) : (
                  <span className="text-sm text-success">Sin cuotas pendientes</span>
                )}
                <span className="text-sm underline">Ver cuotas y cómo pagar</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-4 text-sm">
        <Link className="underline" href="/cuotas">
          Todas mis cuotas
        </Link>
        <Link className="underline" href="/buscar">
          Buscar otro gimnasio
        </Link>
        <Link className="underline" href="/perfil">
          Mi perfil
        </Link>
      </div>
    </main>
  );
}
