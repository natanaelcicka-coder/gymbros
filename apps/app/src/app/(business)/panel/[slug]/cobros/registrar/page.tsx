import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { gymToday } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';
import { MemberSearch } from '../../socios/member-search';
import { PaymentForm } from './payment-form';

export const metadata: Metadata = { title: 'Registrar cobro' };

type Member = { gym_member_id: string; display_name: string; balance_due: string };

export default async function RegisterPaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ socio?: string }>;
}) {
  const { slug } = await params;
  const { socio } = await searchParams;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role === 'trainer') notFound();

  const access = await getGymAccess(gym.gym_id);
  if (access?.writable === false) {
    return (
      <div className="grid max-w-md gap-3">
        <Link className="text-sm underline" href={`/panel/${slug}`}>
          ← Panel
        </Link>
        <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">Registrar cobro</h1>
        <p className="text-sm text-muted-foreground">
          {access.write_block === 'over_limit'
            ? 'El panel está en solo lectura porque el gimnasio tiene más socios activos de los que permite su plan: no se pueden registrar cobros hasta que se resuelva.'
            : `El gimnasio está suspendido o la suscripción venció: no se pueden registrar cobros. Escribinos a ${SUPPORT_EMAIL}.`}
        </p>
      </div>
    );
  }

  // Sin socio, Cobrar es un buscador: el texto viaja por Server Action y la URL solo lleva el UUID elegido.
  if (!socio) {
    return (
      <div className="grid max-w-md gap-3 max-md:gap-4">
        <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">¿A quién le cobrás?</h1>
        <MemberSearch slug={slug} pick="cobrar" autoFocus>
          <p className="text-sm text-muted-foreground">Escribí el nombre, el número de socio o el teléfono.</p>
        </MemberSearch>
      </div>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_gym_member', { p_gym_id: gym.gym_id, p_member_id: socio });
  if (error || !data) notFound();
  const member = data as unknown as Member;

  return (
    <div className="grid min-w-0 max-w-md grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold max-md:font-black max-md:tracking-tight">Registrar cobro</h1>
        <Link
          className="inline-flex min-h-11 items-center text-sm underline"
          href={`/panel/${slug}/socios/${member.gym_member_id}`}
        >
          Ver ficha
        </Link>
      </div>
      <PaymentForm
        key={member.gym_member_id}
        gymId={gym.gym_id}
        slug={slug}
        memberId={member.gym_member_id}
        memberName={member.display_name}
        debt={member.balance_due}
        today={gymToday()}
      />
    </div>
  );
}
