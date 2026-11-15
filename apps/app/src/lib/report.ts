// Reporte del gimnasio (report_summary): lo comparten la pantalla de Reportes y su PDF. Montos como string.

export type Report = {
  collected: string;
  collected_by_method: Record<string, string>;
  invoiced: string;
  pending_total: string;
  overdue_total: string;
  overdue_members: number;
  overdue_rate: string | null; // % con 1 decimal (lo calcula Postgres); null sin socios activos
  new_members: number;
  ended_memberships: number;
  checkins: number;
  active_members: number;
};

export const METHOD: Record<string, string> = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  mercadopago_gym: 'Mercado Pago',
  card: 'Tarjeta',
  other: 'Otro',
};

/** Cobrado por medio en un orden fijo (el de METHOD); un medio desconocido va al final con su código. */
export function methodRows(byMethod: Record<string, string>): { label: string; amount: string }[] {
  const order = Object.keys(METHOD);
  const rank = (code: string) => (order.includes(code) ? order.indexOf(code) : order.length);
  return Object.entries(byMethod)
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([code, amount]) => ({ label: METHOD[code] ?? code, amount }));
}

/** Nombre del archivo: reporte-<@usuario del gimnasio>-<desde>-al-<hasta>.pdf. El slug ya es solo a-z, 0-9 y "-". */
export function reportPdfFilename(slug: string, from: string, to: string): string {
  return `reporte-${slug}-${from}-al-${to}.pdf`;
}
