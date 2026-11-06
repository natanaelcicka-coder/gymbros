// Exportaciones CSV del panel (T38). Las filas llegan con los contactos cifrados:
// se descifran acá, se arma el CSV para Excel en español y se audita en la RPC.
import 'server-only';
import Papa from 'papaparse';
import { decryptField } from '@gymbros/crypto';
import { formatDate } from '@gymbros/core';
import { z } from 'zod';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Query = z.object({
  tipo: z.enum(['socios', 'pagos']),
  desde: isoDate.optional(),
  hasta: isoDate.optional(),
});

type MemberRow = {
  display_name: string;
  phone_encrypted: string | null;
  email_encrypted: string | null;
  status: string;
  joined_on: string;
  plan_name: string | null;
  balance_due: string | null;
  last_checkin_at: string | null;
};

type PaymentRow = { paid_at: string; display_name: string; amount: string; method: string; reference: string | null };

const METHOD: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  mercadopago_gym: 'Mercado Pago del gimnasio',
  card: 'Tarjeta',
  other: 'Otro',
};

const dateTime = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
});

function plain(value: string | null, purpose: 'phone' | 'email'): string {
  if (!value) return '';
  try {
    return decryptField(value, purpose);
  } catch {
    return '';
  }
}

/** 1234.5 → 1234,5 (Excel en español espera coma decimal). */
const decimal = (value: string | null | undefined) => (value ?? '0').replace('.', ',');

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const parsed = Query.safeParse({
    tipo: url.searchParams.get('tipo'),
    desde: url.searchParams.get('desde') ?? undefined,
    hasta: url.searchParams.get('hasta') ?? undefined,
  });
  if (!parsed.success) return new Response('Pedido inválido.', { status: 400 });
  const { tipo, desde, hasta } = parsed.data;

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') return new Response('No encontramos la exportación.', { status: 404 });

  const supabase = await createClient();
  let fields: string[];
  let rows: string[][];
  let filename: string;

  if (tipo === 'socios') {
    const { data, error } = await supabase.rpc('export_members', { p_gym_id: gym.gym_id });
    if (error) return new Response(toUserError(error).message, { status: 400 });
    const members = (data as unknown as MemberRow[] | null) ?? [];
    fields = ['Nombre', 'Teléfono', 'Email', 'Estado', 'Alta', 'Plan', 'Deuda', 'Último ingreso'];
    rows = members.map((member) => [
      member.display_name,
      plain(member.phone_encrypted, 'phone'),
      plain(member.email_encrypted, 'email'),
      member.status === 'active' ? 'Activo' : 'Archivado',
      formatDate(member.joined_on),
      member.plan_name ?? '',
      decimal(member.balance_due),
      member.last_checkin_at ? dateTime.format(new Date(member.last_checkin_at)) : '',
    ]);
    filename = `socios-${slug}.csv`;
  } else {
    if (!desde || !hasta) return new Response('Falta el rango de fechas.', { status: 400 });
    const { data, error } = await supabase.rpc('export_payments', {
      p_gym_id: gym.gym_id,
      p_from: desde,
      p_to: hasta,
    });
    if (error) return new Response(toUserError(error).message, { status: 400 });
    const payments = (data as unknown as PaymentRow[] | null) ?? [];
    fields = ['Fecha', 'Socio', 'Monto', 'Medio', 'Referencia'];
    rows = payments.map((payment) => [
      dateTime.format(new Date(payment.paid_at)),
      payment.display_name,
      decimal(payment.amount),
      METHOD[payment.method] ?? payment.method,
      payment.reference ?? '',
    ]);
    filename = `pagos-${slug}-${desde}-${hasta}.csv`;
  }

  // BOM + punto y coma: Excel en español abre el archivo con las columnas en su lugar.
  const csv = `\uFEFF${Papa.unparse({ fields, data: rows }, { delimiter: ';' })}`;
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
