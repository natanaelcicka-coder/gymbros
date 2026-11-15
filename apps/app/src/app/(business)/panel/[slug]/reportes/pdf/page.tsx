import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileDown } from 'lucide-react';
import { formatDate, formatDateTime, formatMoney, gymToday } from '@gymbros/core';
import { PlanGate } from '@/components/plan-gate';
import { PrintButton } from '@/components/print-button';
import { chainPeriod } from '@/lib/chain-period';
import { canExport } from '@/lib/gym-plan';
import { methodRows, reportPdfTitle, type Report } from '@/lib/report';
import { createClient } from '@/lib/supabase/server';
import { getGymPlan } from '@/server/gym-plan';
import { getGymAccess, getWorkspaces } from '@/server/workspaces';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ desde?: string; hasta?: string }>;
};

// A4 con pie en el margen (marca a la izquierda, página a la derecha). Colores exactos: sin esto el lima no sale.
const PAGE_CSS = `
@page {
  size: A4 portrait;
  margin: 14mm 14mm 16mm;
  @bottom-left { content: "GymBrOS · Reporte del gimnasio"; font: 8pt var(--font-novaform), sans-serif; color: #737373; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt var(--font-novaform), sans-serif; color: #737373; }
}
@media print { html, body { background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`;

// El título de la pestaña es el nombre que propone el navegador al guardar el PDF.
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ slug }, { desde, hasta }, workspace] = await Promise.all([params, searchParams, getWorkspaces()]);
  const gym = workspace?.staff.find((s) => s.slug === slug);
  const { from, to } = chainPeriod(desde, hasta, gymToday());
  return { title: { absolute: gym ? reportPdfTitle(gym.gym_name, from, to) : 'Reporte' } };
}

/** El reporte del período armado como hoja A4 para "Guardar como PDF". Solo números: ningún dato de socios. */
export default async function ReportPdfPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { desde, hasta } = await searchParams;
  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym || gym.role !== 'owner') notFound();

  const { from, to } = chainPeriod(desde, hasta, gymToday());
  const back = `/panel/${slug}/reportes?desde=${from}&hasta=${to}`;

  const supabase = await createClient();
  const [{ data, error }, plan, access] = await Promise.all([
    supabase.rpc('report_summary', { p_gym_id: gym.gym_id, p_from: from, p_to: to }),
    getGymPlan(gym.gym_id),
    getGymAccess(gym.gym_id),
  ]);
  const report = data as unknown as Report | null;

  const toolbar = (
    <Link className="text-sm underline underline-offset-4" href={back}>
      Volver a Reportes
    </Link>
  );

  // La misma regla que el CSV: el PDF es una exportación.
  if (!canExport(plan, access?.write_block)) {
    return (
      <div className="grid gap-4">
        {toolbar}
        <h1 className="text-2xl font-semibold">Descargar PDF</h1>
        <PlanGate plan={plan} feature="csv_export" slug={slug} isOwner />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="grid gap-4">
        {toolbar}
        <p role="alert" className="text-sm text-destructive">
          No pudimos armar el reporte. Probá de nuevo.
        </p>
      </div>
    );
  }

  const methods = methodRows(report.collected_by_method);
  const people = report.overdue_members === 1 ? 'socio' : 'socios';

  return (
    <div className="grid gap-4">
      <style>{PAGE_CSS}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        {toolbar}
        <PrintButton>
          <FileDown aria-hidden className="size-4" />
          Descargar PDF
        </PrintButton>
        <p className="w-full text-xs text-muted-foreground sm:w-auto">
          En la ventana que se abre, elegí “Guardar como PDF” como destino.
        </p>
      </div>

      {/* La hoja: blanca y en negro aunque el panel esté en modo oscuro, igual en pantalla que en papel. */}
      <article
        aria-label="Vista previa del PDF"
        className="mx-auto grid w-full max-w-[210mm] gap-6 rounded-2xl border bg-white p-5 text-[#0b0b0b] shadow-sm sm:p-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none"
      >
        <header className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-5">
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimizar */}
          <img src="/brand/asset-1.svg" alt="GymBrOS" width={130} height={25} className="h-6 w-auto" />
          <p className="text-right text-xs text-neutral-500">
            <span className="block font-bold uppercase tracking-wider text-[#0b0b0b]">Reporte del gimnasio</span>
            Emitido el {formatDateTime(new Date())}
          </p>
        </header>

        <div className="grid gap-1">
          <h1 className="break-words text-3xl font-black tracking-tight">{gym.gym_name}</h1>
          <p className="text-sm text-neutral-600">
            Período: del {formatDate(from)} al {formatDate(to)}
          </p>
        </div>

        <section aria-label="Cobrado" className="grid gap-4 rounded-2xl bg-brand p-6 text-brand-foreground sm:grid-cols-2">
          <div className="grid content-start gap-1">
            <h2 className="text-xs font-bold uppercase tracking-wider">Cobrado en el período</h2>
            <p className="break-words text-3xl font-black tabular-nums tracking-tight sm:text-4xl">{formatMoney(report.collected)}</p>
          </div>
          <div className="grid content-end gap-1 sm:text-right">
            <h2 className="text-xs font-bold uppercase tracking-wider">Cuotas emitidas en el período</h2>
            <p className="break-words text-2xl font-black tabular-nums tracking-tight">{formatMoney(report.invoiced)}</p>
          </div>
        </section>

        <Section title="Cuotas a la fecha de emisión">
          <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
            <Stat label="Pendiente" value={formatMoney(report.pending_total)} />
            <Stat
              label="Vencido"
              value={formatMoney(report.overdue_total)}
              note={
                `${report.overdue_members} ${people}` +
                (report.overdue_rate !== null
                  ? ` · ${report.overdue_rate.replace('.', ',')} % de los socios activos`
                  : '')
              }
            />
          </div>
        </Section>

        <Section title="Socios y asistencia">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
            <Stat label="Altas" value={String(report.new_members)} />
            <Stat label="Bajas" value={String(report.ended_memberships)} />
            <Stat label="Asistencias" value={String(report.checkins)} />
            <Stat label="Socios activos" value={String(report.active_members)} note="a la fecha de emisión" />
          </div>
        </Section>

        <Section title="Cobrado por medio de pago">
          {methods.length === 0 ? (
            <p className="text-sm text-neutral-600">Sin cobros en el período.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-200 text-left text-xs uppercase tracking-wider text-neutral-500">
                  <th scope="col" className="py-2 font-bold">
                    Medio
                  </th>
                  <th scope="col" className="py-2 text-right font-bold">
                    Monto
                  </th>
                </tr>
              </thead>
              <tbody>
                {methods.map((row) => (
                  <tr key={row.label} className="border-b border-neutral-100">
                    <td className="py-2.5">{row.label}</td>
                    <td className="py-2.5 text-right tabular-nums">{formatMoney(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-black">
                  <th scope="row" className="pt-3 text-left">
                    Total cobrado
                  </th>
                  <td className="pt-3 text-right tabular-nums">{formatMoney(report.collected)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </Section>

        <footer className="border-t border-neutral-200 pt-4 text-xs text-neutral-500">
          Montos en pesos argentinos. Pendiente, vencido y socios activos se calculan a la fecha de emisión; el resto,
          dentro del período. Este reporte no incluye datos personales de los socios.
        </footer>
      </article>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 break-inside-avoid">
      <h2 className="text-sm font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="grid content-start gap-1 rounded-2xl border border-neutral-200 p-4">
      <span className="text-xs font-medium text-neutral-500">{label}</span>
      <span className="break-words text-2xl font-black tabular-nums tracking-tight">{value}</span>
      {note && <span className="text-xs text-neutral-500">{note}</span>}
    </div>
  );
}
