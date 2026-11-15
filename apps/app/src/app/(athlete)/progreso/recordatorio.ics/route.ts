// Recordatorio de volver a medirse, para el calendario del celular ("Mi progreso").
// El archivo no lleva datos personales: ni nombre, ni medidas, ni gimnasio; solo la fecha y cada cuánto.
import 'server-only';
import { bodyReminderIcs, gymToday, nextBodyCheckDate } from '@gymbros/core';
import { getClaims } from '@/lib/supabase/server';
import { getMyBody } from '@/server/body';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  // El proxy ya manda al login a quien no tiene sesión; esto cubre el pedido que no pase por él.
  if (!(await getClaims())) return new Response('Volvé a ingresar.', { status: 401 });

  const { entries, reminderMonths } = await getMyBody();
  // Próximo control: última medición + intervalo; sin mediciones, hoy + intervalo.
  const start = nextBodyCheckDate(entries.at(-1)?.measuredOn ?? gymToday(), reminderMonths);

  return new Response(bodyReminderIcs({ months: reminderMonths, start }), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="mis-medidas.ics"',
      'Cache-Control': 'no-store',
    },
  });
}
