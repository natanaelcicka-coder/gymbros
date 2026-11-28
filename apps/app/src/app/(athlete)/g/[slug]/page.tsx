import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { formatDate, formatMoney, invoiceStatusLabel } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { ACTIVE_GYM_COOKIE } from '@/lib/active-gym';
import { adjustmentNote } from '@/lib/invoice-text';
import { GymBar } from '@/components/gym-bar';
import { MemberCard } from '@/components/member-card';
import { RememberActiveGym } from '@/components/remember-active-gym';
import { RenewInfo } from '@/components/renew-info';
import { getMyGyms } from '@/server/athlete';
import { getMyMemberCard } from '@/server/member-card';

export const metadata: Metadata = { title: 'Mi gimnasio' };

export default async function GymPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const gyms = await getMyGyms();
  const gym = gyms.find((g) => g.slug === slug);
  if (!gym) {
    // T62: si el gimnasio cambió su @usuario, el link viejo lleva al nuevo durante 90 días.
    const { data: current } = await (await createClient()).rpc('resolve_gym_slug', { p_slug: slug });
    if (current) redirect(`/g/${current as unknown as string}`);
    notFound();
  }
  const [card, store] = await Promise.all([getMyMemberCard(gym.gym_id), cookies()]);

  return (
    <>
      {/* Entrar por el link de un gimnasio lo deja como el activo. Al cambiar desde acá, se vuelve al inicio. */}
      {store.get(ACTIVE_GYM_COOKIE)?.value !== gym.gym_id && <RememberActiveGym gymId={gym.gym_id} />}
      <GymBar gyms={gyms} active={gym} next="/inicio" />
      <main className="mx-auto flex w-full max-w-md flex-col gap-8 px-5 py-8 md:max-w-2xl">
        <div className="grid gap-3">
          <Link className="flex min-h-11 w-fit items-center text-sm text-muted-foreground underline-offset-4 hover:underline" href="/inicio">
            ← Inicio
          </Link>
          <h1 className="text-2xl font-semibold">{gym.gym_name}</h1>
        </div>

        {card && <MemberCard card={card} />}

        <section className="grid gap-3">
          <h2 className="text-lg font-semibold">Cuotas</h2>
          {gym.invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tenés cuotas por pagar ni del último año.</p>
          ) : (
            <>
              <ul className="grid rounded-2xl border bg-card px-5 text-sm">
                {gym.invoices.map((invoice) => (
                  <li key={invoice.invoice_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b py-3.5 last:border-b-0">
                    <span>
                      {formatDate(invoice.period_start)} → {formatDate(invoice.due_date)}
                    </span>
                    <span>
                      {formatMoney(invoice.amount)}
                      {Number(invoice.balance) > 0 && Number(invoice.balance) !== Number(invoice.amount) && (
                        <span className="ml-2 text-muted-foreground">saldo {formatMoney(invoice.balance)}</span>
                      )}
                      <span className="ml-2 text-muted-foreground">{invoiceStatusLabel(invoice.status)}</span>
                    </span>
                    {/* Renglón propio (w-full): explica por qué el saldo no coincide con el monto. */}
                    {adjustmentNote(invoice.adjustments) && (
                      <span className="w-full text-muted-foreground">{adjustmentNote(invoice.adjustments)}</span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Ves las cuotas del último año y las que tengas por pagar.</p>
            </>
          )}
        </section>

        <section className="grid gap-3">
          <h2 className="text-lg font-semibold">Cómo renovar</h2>
          <RenewInfo instructions={gym.payment_instructions} />
        </section>
      </main>
    </>
  );
}
