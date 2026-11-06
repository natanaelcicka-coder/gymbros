import type { Metadata } from 'next';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Check-in' };

type Result = { status?: string; repeated?: boolean; message?: string };

const VIEW = {
  green: { Icon: CheckCircle2, title: '¡Bienvenido!', detail: 'Al día', className: 'text-success' },
  yellow: { Icon: AlertTriangle, title: 'Podés entrar', detail: 'Vence pronto', className: 'text-warning' },
  red: {
    Icon: XCircle,
    title: 'Tenés una cuota vencida',
    detail: 'Pasá por la recepción',
    className: 'text-destructive',
  },
} as const;

export default async function CheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('checkin_by_qr', { p_token: token });
  const result = (data ?? {}) as Result;

  if (error) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <XCircle aria-hidden className="size-16 text-destructive" />
        <h1 className="text-2xl font-semibold">No pudimos registrar el ingreso</h1>
        <p className="text-sm text-muted-foreground">
          El código puede haber vencido (dura 45 segundos). Escaneá el QR de nuevo o pedile a la recepción que lo
          registre a mano.
        </p>
      </main>
    );
  }

  const view = VIEW[(result.status as keyof typeof VIEW) ?? 'red'] ?? VIEW.red;
  const { Icon } = view;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <Icon aria-hidden className={`size-20 ${view.className}`} />
      <h1 className="text-3xl font-semibold">{view.title}</h1>
      <p className="text-lg">{view.detail}</p>
      {result.repeated && (
        <p className="text-sm text-muted-foreground">Ya habías registrado tu ingreso hace un rato.</p>
      )}
    </main>
  );
}
