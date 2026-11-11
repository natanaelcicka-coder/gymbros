'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import {
  issueTokenAction,
  recentCheckinsAction,
  type KioskToken,
  type RecentCheckin as Checkin,
} from '@/server/actions/checkin';

const ICONS = { green: CheckCircle2, yellow: AlertTriangle, red: XCircle } as const;
const COLORS = { green: 'text-success', yellow: 'text-warning', red: 'text-destructive' } as const;

export function CheckinKiosk({ gymId, branchId }: { gymId: string; branchId: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<Checkin | null>(null);
  const shownAt = useRef(0);
  // El último ingreso visto, aparte de lo que está en pantalla: al borrarlo a los 6 s no se tiene que volver a mostrar.
  const seen = useRef<string | null>(null);

  const refreshToken = useCallback(async () => {
    // Sin red la Server Action rechaza. Ante cualquier error se saca el QR: vence a los 45 s y taparía el aviso.
    const result = await issueTokenAction(gymId, branchId).catch((): KioskToken => ({
      error: 'Sin conexión. Reintentando…',
    }));
    setError(result.error ?? null);
    setQr(result.error ? null : (result.qr ?? null));
  }, [gymId, branchId]);

  useEffect(() => {
    queueMicrotask(() => void refreshToken());
    // Con la pestaña oculta no se piden tokens; al volver, uno nuevo enseguida (el anterior pudo vencer).
    const timer = setInterval(() => {
      if (!document.hidden) void refreshToken();
    }, 30_000);
    const onVisible = () => {
      if (!document.hidden) void refreshToken();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshToken]);

  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.hidden) return;
      // Un corte de red se ignora: el próximo tick reintenta.
      const rows: Checkin[] = await recentCheckinsAction(branchId).catch(() => []);
      const newest = rows[0];
      // Se muestra 6 s cada ingreso nuevo; el mismo no se repite.
      if (newest && newest.created_at !== seen.current && Date.now() - shownAt.current > 6_000) {
        seen.current = newest.created_at;
        shownAt.current = Date.now();
        setLast(newest);
        setTimeout(() => setLast(null), 6_000);
      }
    }, 2_000);
    return () => clearInterval(timer);
  }, [branchId]);

  async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    // atajo: el Wake Lock se pierde al cambiar de pestaña; se vuelve a pedir al tocar de nuevo.
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock;
    if (wakeLock) await wakeLock.request('screen').catch(() => {});
  }

  const Icon = last ? (ICONS[last.access_status as keyof typeof ICONS] ?? ICONS.red) : null;

  return (
    // dark: el kiosco es negro fijo y los tokens claros de estado no llegan a 3:1 sobre negro.
    <div className="dark grid min-h-screen place-items-center gap-6 bg-[#0b0b0b] p-6 text-center text-white">
      {/* Siempre montado: si la región aparece junto con su contenido, el lector de pantalla no lo anuncia. */}
      <div aria-live="polite">
        {last && Icon ? (
          <div className="grid gap-3">
            <Icon className={`mx-auto size-24 ${COLORS[last.access_status as keyof typeof COLORS] ?? COLORS.red}`} />
            <p className="text-5xl font-semibold">{last.display_name}</p>
            <p className="text-2xl">
              {last.access_status === 'green'
                ? 'Al día'
                : last.access_status === 'yellow'
                  ? 'Vence pronto'
                  : 'Cuota vencida'}
            </p>
            {last.medical_valid === false && <p className="text-2xl font-semibold text-warning">Apto vencido</p>}
          </div>
        ) : qr ? (
          <div className="grid gap-3">
            <p className="text-2xl font-black uppercase tracking-tight">
              Escaneá para <span className="text-brand">registrar tu ingreso</span>
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qr}
              alt="Código QR para el check-in"
              className="mx-auto rounded-3xl bg-white p-4"
              width={320}
              height={320}
            />
            <p className="text-sm text-neutral-400">El código cambia cada 30 segundos.</p>
          </div>
        ) : (
          <p className="text-xl">{error ?? 'Generando el código…'}</p>
        )}
      </div>

      <button
        type="button"
        onClick={fullscreen}
        className="rounded-full border border-white/30 px-5 py-2.5 text-sm font-bold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        Pantalla completa
      </button>
    </div>
  );
}
