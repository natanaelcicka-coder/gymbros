'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import {
  issueTokenAction,
  recentCheckinsAction,
  type KioskToken,
  type RecentCheckin as Checkin,
} from '@/server/actions/checkin';
import { KeepScreenOn } from '@/components/keep-screen-on';
import { nextCheckin, openingMark } from './next-checkin';

const ICONS = { green: CheckCircle2, yellow: AlertTriangle, red: XCircle } as const;
const COLORS = { green: 'text-success', yellow: 'text-warning', red: 'text-destructive' } as const;
const noSubscribe = () => () => {};

export function CheckinKiosk({ branchId }: { branchId: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<Checkin | null>(null);
  const shownAt = useRef(0);
  // El último ingreso visto, aparte de lo que está en pantalla: al borrarlo a los 6 s no se tiene que volver a mostrar. null hasta el primer pedido.
  const seen = useRef<string | null>(null);
  const { slug } = useParams<{ slug: string }>();
  // En el iPhone no hay API de pantalla completa: sin esto el botón no hace nada. En el servidor, false.
  const canFullscreen = useSyncExternalStore(
    noSubscribe,
    () => Boolean(document.fullscreenEnabled),
    () => false,
  );

  const refreshToken = useCallback(async () => {
    // Sin red la Server Action rechaza. Ante cualquier error se saca el QR: vence a los 45 s y taparía el aviso.
    const result = await issueTokenAction(branchId).catch((): KioskToken => ({
      error: 'Sin conexión. Reintentando…',
    }));
    setError(result.error ?? null);
    setQr(result.error ? null : (result.qr ?? null));
  }, [branchId]);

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
    const poll = async () => {
      if (document.hidden) return;
      // Un corte de red se ignora: el próximo tick reintenta.
      const rows: Checkin[] = await recentCheckinsAction(branchId).catch(() => []);
      // atajo: si el primer pedido falla se toma como "no había nadie" y el siguiente puede mostrar a alguien de hace 2 minutos.
      seen.current ??= openingMark(rows);
      const next = nextCheckin(rows, seen.current);
      // Se muestra 6 s cada ingreso nuevo; el mismo no se repite.
      if (next && Date.now() - shownAt.current > 6_000) {
        seen.current = next.created_at;
        shownAt.current = Date.now();
        setLast(next);
        setTimeout(() => setLast(null), 6_000);
      }
    };
    // El primero va al abrir, sin esperar 4 s: solo marca desde dónde mirar, así quien entra enseguida sí se muestra.
    queueMicrotask(() => void poll());
    const timer = setInterval(poll, 4_000); // Alcanza (cada ingreso se ve 6 s) y es la mitad de llamadas que cada 2 s.
    return () => clearInterval(timer);
  }, [branchId]);

  async function fullscreen() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }

  const Icon = last ? (ICONS[last.access_status as keyof typeof ICONS] ?? ICONS.red) : null;

  return (
    // dark: el kiosco es negro fijo y los tokens claros de estado no llegan a 3:1 sobre negro.
    // En el celular tapa el chrome del panel (header y barra) sin mover la ruta.
    <div
      data-kiosk
      className="dark grid min-h-dvh place-items-center gap-6 bg-[#0b0b0b] p-6 text-center text-white max-md:fixed max-md:inset-0 max-md:z-50 max-md:overflow-y-auto"
    >
      <Link
        href={`/panel/${slug}`}
        className="absolute left-4 top-[calc(1rem+env(safe-area-inset-top))] inline-flex min-h-11 items-center rounded-full border border-white/30 px-5 text-sm font-bold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
      >
        Salir
      </Link>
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
                  : 'Vencida / sin plan'}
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
      {/* La tablet de la recepción no se tiene que apagar aunque nadie toque "Pantalla completa". */}
      <KeepScreenOn />

      {canFullscreen && (
        <button
          type="button"
          onClick={fullscreen}
          className="rounded-full border border-white/30 px-5 py-2.5 max-md:min-h-11 text-sm font-bold hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Pantalla completa
        </button>
      )}
    </div>
  );
}
