import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { gymToday } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getWorkspaces } from '@/server/workspaces';
import { PaymentForm } from './payment-form';

export const metadata: Metadata = { title: 'Registrar cobro' };

type Member = { gym_member_id: string; display_name: string; invoices?: { balance: string }[] };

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

  const supabase = await createClient();
  const { data: accessData } = await supabase.rpc('my_gym_access', { p_gym_id: gym.gym_id });
  if ((accessData as { writable?: boolean } | null)?.writable === false) {
    return (
      <div className="grid max-w-md gap-3">
        <Link className="text-sm underline" href={`/panel/${slug}`}>
          ← Panel
        </Link>
        <h1 className="text-2xl font-semibold">Registrar cobro</h1>
        <p className="text-sm text-muted-foreground">
          El gimnasio está suspendido o la suscripción venció: no se pueden registrar cobros. Escribinos a{' '}
          {SUPPORT_EMAIL}.
        </p>
      </div>
    );
  }

  if (!socio) {
    return (
      <div className="grid max-w-md gap-3">
        <h1 className="text-2xl font-semibold">Registrar cobro</h1>
        <p className="text-sm text-muted-foreground">Primero elegí al socio.</p>
        <Link className="text-sm underline" href={`/panel/${slug}/socios`}>
          Buscar un socio
        </Link>
      </div>
    );
  }

  const { data, error } = await supabase.rpc('get_gym_member', { p_gym_id: gym.gym_id, p_member_id: socio });
  if (error || !data) notFound();
  const member = data as unknown as Member;
  const debt = (member.invoices ?? []).reduce((total, invoice) => total + Number(invoice.balance), 0).toFixed(2);

  return (
    <div className="grid gap-4">
      <Link className="text-sm underline" href={`/panel/${slug}/socios/${member.gym_member_id}`}>
        ← Ficha
      </Link>
      <h1 className="text-2xl font-semibold">Registrar cobro</h1>
      <PaymentForm
        gymId={gym.gym_id}
        slug={slug}
        memberId={member.gym_member_id}
        memberName={member.display_name}
        debt={debt}
        today={gymToday()}
      />
    </div>
  );
}
