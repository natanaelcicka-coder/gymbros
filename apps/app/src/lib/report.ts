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

/** Título de la página = nombre del archivo al "Guardar como PDF". Sin "/": el navegador los cambia por "_". */
export function reportPdfTitle(gymName: string, from: string, to: string): string {
  const day = (date: string) => date.split('-').reverse().join('-');
  return `Reporte ${gymName.replace(/[\\/:*?"<>|\s]+/g, ' ').trim()} del ${day(from)} al ${day(to)}`;
}
