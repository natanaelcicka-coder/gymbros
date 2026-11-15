// El reporte del período como archivo PDF (descarga directa, sin pasar por imprimir). Solo cifras de report_summary.
import 'server-only';
import { gymToday } from '@gymbros/core';
import { z } from 'zod';
import { chainPeriod } from '@/lib/chain-period';
import { canExport } from '@/lib/gym-plan';
import { reportPdfFilename, type Report } from '@/lib/report';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { renderReportPdf } from '@/server/report-pdf';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Query = z.object({ desde: isoDate.optional(), hasta: isoDate.optional() });

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const parsed = Query.safeParse({
    desde: url.searchParams.get('desde') ?? undefined,
    hasta: url.searchParams.get('hasta') ?? undefined,
  });
  if (!parsed.success) return new Response('Pedido inválido.', { status: 400 });

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') return new Response('No encontramos el reporte.', { status: 404 });

  // El mismo período que muestra la pantalla de Reportes (y el mismo tope de 366 días que la RPC).
  const { from, to } = chainPeriod(parsed.data.desde, parsed.data.hasta, gymToday());
  const supabase = await createClient();
  const [{ data, error }, plan, access] = await Promise.all([
    supabase.rpc('report_summary', { p_gym_id: gym.gym_id, p_from: from, p_to: to }),
    getGymPlan(gym.gym_id),
    getGymAccess(gym.gym_id),
  ]);
  // La misma regla que el CSV: el PDF es una exportación.
  if (!canExport(plan, access?.write_block)) {
    return new Response('Tu plan no incluye exportar reportes.', { status: 403 });
  }
  if (error || !data) return new Response('No pudimos armar el reporte. Probá de nuevo.', { status: 502 });

  const pdf = await renderReportPdf({
    gymName: gym.gym_name,
    from,
    to,
    report: data as unknown as Report,
    issuedAt: new Date(),
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${reportPdfFilename(slug, from, to)}"`,
      'Cache-Control': 'no-store',
    },
  });
}
