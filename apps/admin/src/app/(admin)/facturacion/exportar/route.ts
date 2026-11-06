// CSV para el contador (T42): facturas SaaS del filtro actual, con BOM y punto y coma.
import 'server-only';
import { formatDate } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Invoice = {
  gym_name: string;
  period_start: string;
  period_end: string;
  due_date: string;
  amount: string;
  paid: string;
  balance: string;
  status: string;
  arca_cae: string | null;
};

const STATUS: Record<string, string> = { open: 'Abierta', partial: 'Parcial', paid: 'Pagada', void: 'Anulada' };
const decimal = (value: string) => value.replace('.', ',');

export async function GET(request: Request) {
  const url = new URL(request.url);
  const estado = url.searchParams.get('estado') ?? '';
  const vencidas = url.searchParams.get('vencidas') === '1';

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('admin_list_saas_invoices', {
    p_status: (estado || null) as unknown as string,
    p_overdue: vencidas,
    p_limit: 200,
  });
  if (error) return new Response('No pudimos exportar.', { status: 403 });

  const rows = ((data as unknown as Invoice[] | null) ?? []).map((invoice) => [
    invoice.gym_name,
    formatDate(invoice.period_start),
    formatDate(invoice.period_end),
    formatDate(invoice.due_date),
    decimal(invoice.amount),
    decimal(invoice.paid),
    decimal(invoice.balance),
    STATUS[invoice.status] ?? invoice.status,
    invoice.arca_cae ?? '',
  ]);

  const fields = ['Gimnasio', 'Período desde', 'Período hasta', 'Vence', 'Monto', 'Pagado', 'Saldo', 'Estado', 'CAE'];
  const cell = (value: string) => (/[";\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const csv = `\uFEFF${[fields, ...rows].map((row) => row.map(cell).join(';')).join('\r\n')}`;

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="facturacion-gymbros.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
