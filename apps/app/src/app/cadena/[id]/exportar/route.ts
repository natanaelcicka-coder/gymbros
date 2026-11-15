// Comparativo de la cadena en CSV: una fila por gimnasio, solo números (sin datos de socios).
import 'server-only';
import { chainReportRangeSchema } from '@gymbros/core';
import { SHARE_LEVEL_LABEL } from '@/lib/chain-labels';
import { toCsv } from '@/lib/csv';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import type { ChainReport } from '@/server/chains';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NOT_SHARED = 'No compartido';
/** 1234.5 → 1234,5 (Excel en español espera coma decimal). */
const decimal = (value: string | null) => (value === null ? NOT_SHARED : value.replace('.', ','));

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  const parsed = chainReportRangeSchema.safeParse({
    chainId: id,
    from: url.searchParams.get('desde'),
    to: url.searchParams.get('hasta'),
  });
  if (!parsed.success) return new Response('Pedido inválido.', { status: 400 });

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return new Response('Iniciá sesión.', { status: 401 });

  // chain_report vuelve a chequear el rol, el MFA y qué gimnasios ve.
  const { data, error } = await supabase.rpc('chain_report', {
    p_chain_id: parsed.data.chainId,
    p_from: parsed.data.from,
    p_to: parsed.data.to,
  });
  if (error) return new Response(toUserError(error).message, { status: 400 });
  const report = data as unknown as ChainReport;

  const fields = [
    'Gimnasio',
    'Usuario',
    'Comparte',
    'Socios activos (hoy)',
    'Altas',
    'Bajas',
    'Asistencias',
    'Socios que deben (hoy)',
    '% de socios que deben',
    'Cobrado',
    'Emitido',
    'Pendiente (hoy)',
    'Vencido (hoy)',
  ];
  const rows = report.gyms.map((gym) => [
    gym.name,
    `@${gym.slug}`,
    SHARE_LEVEL_LABEL[gym.share_level] ?? gym.share_level,
    String(gym.active_members),
    String(gym.new_members),
    String(gym.ended_memberships),
    String(gym.checkins),
    String(gym.overdue_members),
    gym.overdue_rate === null ? '' : gym.overdue_rate.replace('.', ','),
    decimal(gym.collected),
    decimal(gym.invoiced),
    decimal(gym.pending_total),
    decimal(gym.overdue_total),
  ]);
  const t = report.totals;
  rows.push([
    'Total',
    '',
    '',
    String(t.active_members),
    String(t.new_members),
    String(t.ended_memberships),
    String(t.checkins),
    String(t.overdue_members),
    '',
    decimal(t.collected),
    decimal(t.invoiced),
    decimal(t.pending_total),
    decimal(t.overdue_total),
  ]);

  return new Response(toCsv(fields, rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="cadena-${parsed.data.from}-${parsed.data.to}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
