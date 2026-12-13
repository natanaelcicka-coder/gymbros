import { formatDate } from '@gymbros/core';

export type MemberStatusInput = {
  today: string;
  access_status: string;
  plan_name: string | null;
  next_due_date: string | null;
  free_pass?: { from: string; until: string } | null;
};

export type MemberStatus = {
  tone: 'ok' | 'soon' | 'late' | 'none';
  title: string;
  detail: string;
};

/** Días entre dos fechas "AAAA-MM-DD" del gimnasio (b - a). */
export function daysBetween(a: string, b: string) {
  return Math.round(
    (Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86_400_000,
  );
}

/**
 * Lo que dice el carnet en grande. El color lo decide la base (access_status, con la tolerancia del gimnasio);
 * acá solo se elige la frase: "atrasado" y "sin plan" son rojos los dos, pero al socio le dicen cosas distintas.
 * Fechas ISO en la zona del gimnasio: se comparan como texto.
 */
export function memberStatus(card: MemberStatusInput): MemberStatus {
  const due = card.next_due_date;
  const pass = card.free_pass;
  if (card.access_status === 'green') {
    if (pass && pass.from <= card.today && card.today < pass.until) {
      return { tone: 'ok', title: 'Pase libre', detail: `Tu pase libre termina el ${formatDate(pass.until)}` };
    }
    return {
      tone: 'ok',
      title: 'Pago al día',
      detail: due ? `Próximo vencimiento: ${formatDate(due)}` : 'No tenés cuotas pendientes',
    };
  }
  if (card.access_status === 'yellow') {
    if (due && due < card.today) {
      return { tone: 'soon', title: 'Pago vencido', detail: `Venció el ${formatDate(due)}. Pagalo para seguir al día` };
    }
    return {
      tone: 'soon',
      title: 'Vence pronto',
      detail: due === card.today ? 'Vence hoy' : `Vence el ${formatDate(due ?? card.today)}`,
    };
  }
  // Rojo: con una cuota vencida es atraso; sin ella, el plan está de baja o en pausa (o no hay plan).
  if (card.plan_name && due && due < card.today) {
    const days = daysBetween(due, card.today);
    return {
      tone: 'late',
      title: 'Pago atrasado',
      detail: `Hace ${days} ${days === 1 ? 'día' : 'días'} (venció el ${formatDate(due)})`,
    };
  }
  return { tone: 'none', title: 'Sin plan activo', detail: 'Consultá en la recepción' };
}

/**
 * Anillo de Inicio: cuántos días faltan para el vencimiento y qué parte del período queda (1 = recién pagado).
 * El período va desde el vencimiento anterior (prev) hasta este; sin anterior, se toma un mes.
 */
export function daysLeft(due: string, today: string, prev: string | null) {
  const days = daysBetween(today, due);
  const total = prev ? daysBetween(prev, due) : 30;
  return { days, fraction: total > 0 ? Math.min(1, Math.max(0, days / total)) : 0 };
}
