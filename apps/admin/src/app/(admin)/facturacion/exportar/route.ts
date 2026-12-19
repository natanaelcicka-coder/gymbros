// CSV para el contador (T42): facturas SaaS del filtro actual, con BOM y punto y coma.
import 'server-only';
import Papa from 'papaparse';
import { z } from 'zod';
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
const PAGE = 200; // el máximo que acepta admin_list_saas_invoices
const MAX_PAGES = 50; // 10.000 facturas: de sobra para el contador y acota el trabajo de una descarga
// Los mismos filtros que la página de facturación ('' = sin filtro).
const Query = z.object({
  estado: z.enum(['', 'open', 'partial', 'paid', 'void']).default(''),
  vencidas: z.enum(['', '0', '1']).default(''),
});

export async function GET(request: Request) {
  const query = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return new Response('Filtro inválido.', { status: 400 });
  const estado = query.data.estado;
  const vencidas = query.data.vencidas === '1';

  const supabase = await createClient();
  // Antes cortaba en 200 sin avisar: se recorren todas las páginas.
  const invoices: Invoice[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabase.rpc('admin_list_saas_invoices', {
      p_status: (estado || null) as unknown as string,
      p_overdue: vencidas,
      p_limit: PAGE,
      p_offset: page * PAGE,
    });
    if (error) return new Response('No pudimos exportar.', { status: 403 });
    const batch = (data as unknown as Invoice[] | null) ?? [];
    invoices.push(...batch);
    if (batch.length < PAGE) break;
  }

  const rows = invoices.map((invoice) => [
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
  // escapeFormulae: el nombre del gimnasio lo escribe su dueño; "=HYPERLINK(...)" no se ejecuta en Excel.
  // Regex propia: la de `true` no ve la fórmula si el nombre tiene un salto de línea.
  const csv = `\uFEFF${Papa.unparse({ fields, data: rows }, { delimiter: ';', escapeFormulae: /^[=+\-@\t\r]/ })}`;

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="facturacion-gymbros.csv"',
      'Cache-Control': 'no-store',
    },
  });
}
