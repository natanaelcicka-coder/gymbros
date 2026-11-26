import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { BadgeCelebration } from '@/components/badge-celebration';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';
import { parseEarned } from '@/lib/badges';

export const metadata: Metadata = { title: 'Check-in' };

type Result = { status?: string; repeated?: boolean; message?: string; gym_id?: string; badges?: unknown };

const VIEW = {
  green: { Icon: CheckCircle2, title: '¡Bienvenido!', detail: 'Al día', className: 'text-success' },
  yellow: { Icon: AlertTriangle, title: 'Podés entrar', detail: 'Vence pronto', className: 'text-warning' },
  // Rojo también es "sin plan" o "plan en pausa": no se le puede decir a todos que deben una cuota.
  red: {
    Icon: XCircle,
    title: 'Pasá por la recepción',
    detail: 'Tu cuota está vencida o no tenés un plan activo.',
    className: 'text-destructive',
  },
} as const;

export default async function CheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('checkin_by_qr', { p_token: token });
  const result = (data ?? {}) as Result;

  if (error) {
    const { code, message } = toUserError(error);
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <XCircle aria-hidden className="size-16 text-destructive" />
        <h1 className="text-2xl font-semibold">No pudimos registrar el ingreso</h1>
        <p className="text-sm text-muted-foreground">
          {code === 'TOKEN_INVALID'
            ? 'El código puede haber vencido (dura 45 segundos). Escaneá el QR de nuevo o pedile a la recepción que lo registre a mano.'
            : code === 'UNKNOWN'
              ? // Una falla nuestra no es un código vencido: volver a escanear no la arregla.
                'Tuvimos un problema de nuestro lado. Probá de nuevo en un momento o pedile a la recepción que lo registre a mano.'
              : code === 'GYM_OVER_LIMIT' || code === 'GYM_NOT_WRITABLE'
                ? // El socio no tiene que enterarse de la situación del gimnasio con GymBrOS.
                  'Pedile a la recepción que registre tu ingreso.'
                : message}
        </p>
        <Link className="inline-flex min-h-11 items-center text-sm underline" href="/inicio">
          Ir a mi inicio
        </Link>
      </main>
    );
  }

  const view = VIEW[(result.status as keyof typeof VIEW) ?? 'red'] ?? VIEW.red;
  const { Icon } = view;
  // Insignias que se ganaron con este ingreso: se festejan acá mismo, encima del semáforo.
  const earned = parseEarned(result.badges);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <Icon aria-hidden className={`size-20 ${view.className}`} />
      <h1 className="text-3xl font-semibold">{view.title}</h1>
      <p className="text-lg">{view.detail}</p>
      {result.repeated && (
        <p className="text-sm text-muted-foreground">Ya habías registrado tu ingreso hace un rato.</p>
      )}
      {view === VIEW.red && (
        <Link className="inline-flex min-h-11 items-center text-sm underline" href="/cuotas">
          Ver mis cuotas
        </Link>
      )}
      <Link className="inline-flex min-h-11 items-center text-sm underline" href="/inicio">
        Ir a mi inicio
      </Link>
      {result.gym_id && earned.length > 0 && <BadgeCelebration gymId={result.gym_id} earned={earned} />}
    </main>
  );
}
