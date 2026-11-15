// PDF del reporte del gimnasio (A4), armado en el servidor con @react-pdf/renderer. Solo cifras: ningún dato de socios.
import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Document, Font, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { formatDate, formatDateTime, formatMoney } from '@gymbros/core';
import { methodRows, type Report } from '../lib/report'; // relativo: Vitest corre sin el alias @/

// Next corre con cwd en apps/app; next.config.ts suma estos archivos al deploy (outputFileTracingIncludes).
const file = (rel: string) => readFileSync(path.join(process.cwd(), rel));

// TTF y no woff2: el recorte de fuentes de la librería falla con woff2. La licencia (fsType 4) permite incrustarla.
const FONT_WEIGHTS = { regular: 400, bold: 700, black: 900 } as const;
Font.register({
  family: 'Novaform',
  fonts: Object.entries(FONT_WEIGHTS).map(([name, fontWeight]) => ({
    src: `data:font/ttf;base64,${file(`src/fonts/novaform-${name}.ttf`).toString('base64')}`,
    fontWeight,
  })),
});
// Sin guiones de corte: un monto o un nombre partido en dos se lee mal.
Font.registerHyphenationCallback((word) => [word]);

// El logo oficial (negro y lima) leído del mismo SVG que usa el panel.
const LOGO = [...file('public/brand/asset-1.svg').toString('utf8').matchAll(/<path( class="cls-1")? d="([^"]+)"/g)].map(
  (m) => ({ d: m[2] as string, lime: Boolean(m[1]) }),
);

const INK = '#0b0b0b';
const MUTED = '#737373';
const LINE = '#e5e5e5';
const LIME = '#c8f032';

const s = StyleSheet.create({
  page: { fontFamily: 'Novaform', fontSize: 10, color: INK, paddingTop: 40, paddingBottom: 56, paddingHorizontal: 40 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  kicker: { fontSize: 8, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase' },
  small: { fontSize: 8, color: MUTED },
  gym: { fontSize: 26, fontWeight: 900, marginTop: 20 },
  period: { fontSize: 10, color: MUTED, marginTop: 4 },
  hero: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    backgroundColor: LIME,
    borderRadius: 14,
    padding: 20,
    marginTop: 20,
  },
  heroBig: { fontSize: 28, fontWeight: 900, marginTop: 4 },
  heroMid: { fontSize: 17, fontWeight: 900, marginTop: 4, textAlign: 'right' },
  section: { marginTop: 22 },
  sectionTitle: { fontSize: 10, fontWeight: 700, marginBottom: 8 },
  row: { flexDirection: 'row', columnGap: 8 },
  card: { flex: 1, borderWidth: 1, borderColor: LINE, borderRadius: 12, padding: 12 },
  cardLabel: { fontSize: 8, color: MUTED },
  cardValue: { fontSize: 18, fontWeight: 900, marginTop: 4 },
  cardNote: { fontSize: 7.5, color: MUTED, marginTop: 4 },
  th: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    fontSize: 7.5,
    fontWeight: 700,
    color: MUTED,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  tr: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#f5f5f5' },
  total: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 9, fontWeight: 900 },
  note: { marginTop: 22, paddingTop: 10, borderTopWidth: 1, borderTopColor: LINE, fontSize: 7.5, color: MUTED, lineHeight: 1.4 },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 7.5,
    color: MUTED,
  },
});

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View style={s.card}>
      <Text style={s.cardLabel}>{label}</Text>
      <Text style={s.cardValue}>{value}</Text>
      {note ? <Text style={s.cardNote}>{note}</Text> : null}
    </View>
  );
}

export type ReportPdfInput = { gymName: string; from: string; to: string; report: Report; issuedAt: Date };

export function ReportPdf({ gymName, from, to, report, issuedAt }: ReportPdfInput) {
  const methods = methodRows(report.collected_by_method);
  const overdueNote =
    `${report.overdue_members} ${report.overdue_members === 1 ? 'socio' : 'socios'}` +
    (report.overdue_rate !== null ? ` · ${report.overdue_rate.replace('.', ',')} % de los socios activos` : '');

  return (
    <Document title={`Reporte ${gymName}`} author="GymBrOS" creator="GymBrOS" producer="GymBrOS" language="es-AR">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <Svg viewBox="0 0 1598.56 306" width={110} height={21}>
            {LOGO.map((p, i) => (
              <Path key={i} d={p.d} fill={p.lime ? LIME : INK} />
            ))}
          </Svg>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.kicker}>Reporte del gimnasio</Text>
            <Text style={[s.small, { marginTop: 2 }]}>Emitido el {formatDateTime(issuedAt)}</Text>
          </View>
        </View>

        <Text style={s.gym}>{gymName}</Text>
        <Text style={s.period}>
          Período: del {formatDate(from)} al {formatDate(to)}
        </Text>

        <View style={s.hero}>
          <View>
            <Text style={s.kicker}>Cobrado en el período</Text>
            <Text style={s.heroBig}>{formatMoney(report.collected)}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.kicker}>Cuotas emitidas en el período</Text>
            <Text style={s.heroMid}>{formatMoney(report.invoiced)}</Text>
          </View>
        </View>

        <View style={s.section} wrap={false}>
          <Text style={s.sectionTitle}>Cuotas a la fecha de emisión</Text>
          <View style={s.row}>
            <Stat label="Pendiente" value={formatMoney(report.pending_total)} />
            <Stat label="Vencido" value={formatMoney(report.overdue_total)} note={overdueNote} />
          </View>
        </View>

        <View style={s.section} wrap={false}>
          <Text style={s.sectionTitle}>Socios y asistencia</Text>
          <View style={s.row}>
            <Stat label="Altas" value={String(report.new_members)} />
            <Stat label="Bajas" value={String(report.ended_memberships)} />
            <Stat label="Asistencias" value={String(report.checkins)} />
            <Stat label="Socios activos" value={String(report.active_members)} note="a la fecha de emisión" />
          </View>
        </View>

        <View style={s.section} wrap={false}>
          <Text style={s.sectionTitle}>Cobrado por medio de pago</Text>
          {methods.length === 0 ? (
            <Text style={{ color: MUTED }}>Sin cobros en el período.</Text>
          ) : (
            <View>
              <View style={s.th}>
                <Text>Medio</Text>
                <Text>Monto</Text>
              </View>
              {methods.map((row) => (
                <View key={row.label} style={s.tr}>
                  <Text>{row.label}</Text>
                  <Text>{formatMoney(row.amount)}</Text>
                </View>
              ))}
              <View style={s.total}>
                <Text>Total cobrado</Text>
                <Text>{formatMoney(report.collected)}</Text>
              </View>
            </View>
          )}
        </View>

        <Text style={s.note}>
          Montos en pesos argentinos. Pendiente, vencido y socios activos se calculan a la fecha de emisión; el resto,
          dentro del período. Este reporte no incluye datos personales de los socios.
        </Text>

        <View style={s.footer} fixed>
          <Text>GymBrOS · Reporte del gimnasio</Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export function renderReportPdf(input: ReportPdfInput): Promise<Buffer> {
  return renderToBuffer(<ReportPdf {...input} />);
}
