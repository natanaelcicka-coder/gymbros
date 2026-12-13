import type { Metadata } from 'next';
import Link from 'next/link';
import { BellRing, CalendarPlus, LockKeyhole, TriangleAlert } from 'lucide-react';
import { formatDate, gymToday, isBodyCheckDue, nextBodyCheckDate } from '@gymbros/core';
import { cn } from '@gymbros/ui';
import { GymBar } from '@/components/gym-bar';
import { getActiveGym } from '@/server/active-gym';
import { SUPPORT_EMAIL } from '@/lib/support';
import { getMyBody } from '@/server/body';
import { ConsentForm, ReminderForm, SexChoice, WithdrawForm } from './body-forms';
import { BodyHistory } from './body-history';
import { BodyStudio } from './body-studio';

export const metadata: Metadata = { title: 'Mi progreso' };

const FOCUS = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring';
const CARD = 'grid gap-4 rounded-3xl border bg-card p-5 text-card-foreground';

export default async function ProgresoPage() {
  const [{ gyms, active }, body] = await Promise.all([getActiveGym(), getMyBody()]);
  const sex = body.sex;
  const ready = sex !== null && body.consented;

  const today = gymToday();
  const last = body.entries.at(-1)?.measuredOn ?? null;
  const due = isBodyCheckDue(last, body.reminderMonths, today);
  const next = nextBodyCheckDate(last ?? today, body.reminderMonths);
  // Lo guardado, se pueda leer o no: con un consentimiento que ya no es el vigente igual se tiene que poder borrar.
  const stored = body.entries.length + body.unreadable;

  return (
    <>
      {active && <GymBar gyms={gyms} active={active} next="/progreso" />}
      {/* En escritorio el estado principal usa el ancho: la figura a un lado y los datos al otro. */}
      <main className={cn('mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-6', ready && 'lg:max-w-6xl')}>
        <div className="grid gap-1">
          <Link className={`flex min-h-11 w-fit items-center text-sm underline ${FOCUS}`} href="/inicio">
            ← Inicio
          </Link>
          <h1 className="text-2xl font-bold">Mi progreso</h1>
        </div>

        {sex === null && body.sexUnreadable ? (
          // La figura no se cambia (la RPC da ALREADY_EXISTS): ofrecer elegirla dejaría a la persona trabada en un error.
          <section aria-labelledby="figura-ilegible" className={CARD}>
            <h2 id="figura-ilegible" className="flex items-center gap-3 text-lg font-semibold">
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground"
              >
                <TriangleAlert className="size-5" />
              </span>
              No pudimos leer tu figura
            </h2>
            <p className="text-sm leading-relaxed">
              Tu figura está guardada, pero ahora no la podemos leer y no se puede volver a elegir. Escribinos a{' '}
              {SUPPORT_EMAIL} y lo revisamos.
            </p>
          </section>
        ) : sex === null ? (
          <section aria-labelledby="figura-elegir" className={CARD}>
            <div className="grid gap-1">
              <h2 id="figura-elegir" className="text-lg font-semibold">
                Elegí tu figura
              </h2>
              <p className="text-sm text-muted-foreground">
                Con eso armamos tu figura 3D y estimamos tu grasa y tu músculo. Solo lo ves vos. Una vez elegida no se
                puede cambiar.
              </p>
            </div>
            <SexChoice />
          </section>
        ) : !body.consented ? (
          <section aria-labelledby="consentimiento-titulo" className={CARD}>
            <h2 id="consentimiento-titulo" className="flex items-center gap-3 text-lg font-semibold">
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground"
              >
                <LockKeyhole className="size-5" />
              </span>
              Antes de empezar
            </h2>
            <p className="text-sm leading-relaxed">
              Tus medidas son tuyas. Se guardan cifradas y solo vos las ves: ni tu gimnasio ni el equipo de GymBrOS las
              ven en sus paneles. Las usamos para armar tu figura 3D y mostrarte tu evolución. Podés borrar una medición
              o dejar de usar Mi progreso cuando quieras; en ese momento se borran todas. El IMC, la grasa y el músculo
              que te mostramos son una estimación a partir de tus medidas, no un resultado clínico comprobado: para un
              valor preciso, consultá a un nutricionista.
            </p>
            <ConsentForm />
            {/* Cambió el texto y hay mediciones de antes: quien no quiera aceptarlo igual puede borrar lo suyo. */}
            {stored > 0 && (
              <div className="grid gap-3 border-t pt-4">
                <p className="text-sm text-muted-foreground">
                  Ya tenés {stored} {stored === 1 ? 'medición guardada' : 'mediciones guardadas'}. Si no querés seguir,
                  podés borrarlas ahora.
                </p>
                <WithdrawForm />
              </div>
            )}
          </section>
        ) : (
          <>
            {due && (
              <p className="flex items-start gap-3 rounded-3xl bg-brand p-4 text-brand-foreground">
                <BellRing aria-hidden className="mt-0.5 size-5 shrink-0" />
                <span className="grid gap-1">
                  <span className="font-semibold">Toca actualizar tus medidas para registrar tu avance</span>
                  <Link
                    href="#medir"
                    className="flex min-h-11 w-fit items-center font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-foreground"
                  >
                    Cargar mis medidas
                  </Link>
                </span>
              </p>
            )}

            <BodyStudio sex={sex} entries={body.entries} today={today} underBar={Boolean(active)} />

            <BodyHistory sex={sex} entries={body.entries} broken={body.broken} />

            <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
              <section aria-labelledby="recordatorio-titulo" className={CARD}>
                <h2 id="recordatorio-titulo" className="text-lg font-semibold">
                  Recordatorio
                </h2>
                <ReminderForm months={body.reminderMonths} />
                <p className="text-sm">
                  {/* Vencido no es "próximo": la fecha ya pasó y arriba está el cartel de que toca medirse. */}
                  {due ? 'Tu control era el ' : 'Tu próximo control: '}
                  <span className="font-semibold tabular-nums">{formatDate(next)}</span>
                  {due && ': ya te toca medirte.'}
                </p>
                {/* <a> y no <Link>: es un archivo para descargar, no una pantalla. */}
                <a
                  href="/progreso/recordatorio.ics"
                  download
                  className={`flex min-h-11 w-fit items-center gap-2 rounded-md text-sm font-semibold underline ${FOCUS}`}
                >
                  <CalendarPlus aria-hidden className="size-5" />
                  Agregar a mi calendario
                </a>
                {/* El .ics agenda el 28 cuando el día es 29, 30 o 31 (ver bodyReminderIcs): se avisa para que no parezca un error. */}
                {Number(next.slice(8)) > 28 && (
                  <p className="text-xs text-muted-foreground">
                    En el calendario queda el día 28: así se repite todos los meses, también en los más cortos.
                  </p>
                )}
              </section>

              <section aria-labelledby="ajustes-titulo" className={CARD}>
                <h2 id="ajustes-titulo" className="text-lg font-semibold">
                  Ajustes
                </h2>
                <WithdrawForm />
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
