import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate, formatMoney, gymToday } from '@gymbros/core';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import {
  ActionLink,
  EmptyState,
  FilterChips,
  Notice,
  PageHeader,
  StatTile,
  StatusPill,
  TableCard,
  type Tone,
} from '@/components/admin-ui';
import { AlertIcon, ReceiptIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';
import { GymCell } from '../gimnasios/gym-pills';
import { InvoiceActions } from './billing-forms';

export const metadata: Metadata = { title: 'Facturación' };

type Invoice = {
  invoice_id: string;
  gym_id: string;
  gym_name: string;
  period_start: string;
  period_end: string;
  due_date: string;
  amount: string;
  paid: string;
  balance: string;
  status: string;
  arca_cae: string | null;
};

const STATUS: Record<string, string> = {
  open: 'Abierta',
  partial: 'Parcial',
  paid: 'Pagada',
  void: 'Anulada',
};

const STATUS_TONE: Record<string, Tone> = { open: 'warning', partial: 'warning', paid: 'success', void: 'neutral' };

const FILTERS = [
  { id: '', label: 'Todas' },
  { id: 'open', label: 'Abiertas' },
  { id: 'partial', label: 'Parciales' },
  { id: 'paid', label: 'Pagadas' },
  { id: 'void', label: 'Anuladas' },
];

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; vencidas?: string }>;
}) {
  const { estado = '', vencidas = '' } = await searchParams;
  const { supabase, platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'finance';

  const invoicesResult = await supabase.rpc('admin_list_saas_invoices', {
    p_status: (estado || null) as unknown as string,
    p_overdue: vencidas === '1',
    // atajo: las 200 más nuevas (el CSV trae todas); paginar cuando haga falta ver más atrás en pantalla.
    p_limit: 200,
  });

  const invoices = (invoicesResult.data as unknown as Invoice[] | null) ?? [];
  const base = '/facturacion';
  const withQuery = (next: Record<string, string>) => {
    const params = new URLSearchParams({ ...(estado ? { estado } : {}), ...(vencidas ? { vencidas } : {}), ...next });
    for (const [key, value] of [...params]) if (!value) params.delete(key);
    return `${base}${params.size ? `?${params.toString()}` : ''}`;
  };
  const exportQuery = new URLSearchParams({
    ...(estado ? { estado } : {}),
    ...(vencidas ? { vencidas } : {}),
  });

  // Mismo criterio que p_overdue de la RPC; todos los gimnasios v1 están en hora argentina.
  const today = gymToday();
  const isOverdue = (invoice: Invoice) =>
    (invoice.status === 'open' || invoice.status === 'partial') && invoice.due_date < today;
  // Solo se cuentan filas: la plata la suma Postgres, nunca JavaScript.
  const toCollect = invoices.filter((invoice) => invoice.status === 'open' || invoice.status === 'partial').length;
  const overdue = invoices.filter(isOverdue).length;
  const paid = invoices.filter((invoice) => invoice.status === 'paid').length;

  const filterLabel = [
    estado ? FILTERS.find((filter) => filter.id === estado)?.label.toLowerCase() : '',
    vencidas === '1' ? 'vencidas' : '',
  ]
    .filter(Boolean)
    .join(' y ');

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Facturación"
        description="Lo que GymBrOS le factura a cada gimnasio. No incluye los cobros a socios."
        actions={
          <ActionLink
            variant="outline"
            href={`${base}/exportar${exportQuery.size ? `?${exportQuery.toString()}` : ''}`}
          >
            Exportar CSV
          </ActionLink>
        }
      />

      {invoicesResult.error ? (
        <Notice tone="danger">
          No pudimos traer las facturas.{' '}
          <Link href={withQuery({})} className="font-semibold underline underline-offset-4">
            Probá de nuevo
          </Link>
          .
        </Notice>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile tone="hero" label="Por cobrar" value={toCollect} hint="Abiertas o parciales, en esta lista." />
            <StatTile
              tone={overdue > 0 ? 'danger' : 'success'}
              label="Vencidas"
              value={overdue}
              hint={overdue > 0 ? 'Pasaron la fecha de vencimiento sin pagarse.' : 'Ninguna pasada de fecha.'}
              href={vencidas === '1' ? undefined : withQuery({ vencidas: '1', estado: '' })}
            />
            <StatTile label="Pagadas" value={paid} hint={`De ${invoices.length} en esta lista.`} />
          </div>

          <div className="grid gap-3">
            <FilterChips
              label="Filtrar facturas"
              items={[
                ...FILTERS.map((filter) => ({
                  href: withQuery({ estado: filter.id }),
                  label: filter.label,
                  active: estado === filter.id,
                })),
                {
                  href: withQuery({ vencidas: vencidas === '1' ? '' : '1' }),
                  label: (
                    <>
                      <AlertIcon className="size-4" />
                      Vencidas
                    </>
                  ),
                  active: vencidas === '1',
                },
              ]}
            />
            {canEdit && (
              <p className="text-sm text-muted-foreground">
                Para emitir una factura, buscá el gimnasio en{' '}
                <Link className="font-semibold text-foreground underline underline-offset-4" href="/gimnasios">
                  Gimnasios
                </Link>
                .
              </p>
            )}
          </div>

          {invoices.length === 0 ? (
            filterLabel ? (
              <EmptyState
                icon={<ReceiptIcon />}
                title={`No hay facturas ${filterLabel}`}
                action={
                  <ActionLink href={base} variant="outline">
                    Ver todas
                  </ActionLink>
                }
              >
                Con este filtro no aparece ninguna. Probá con otro o mirá todas.
              </EmptyState>
            ) : (
              <EmptyState
                icon={<ReceiptIcon />}
                title="Todavía no hay facturas"
                action={canEdit ? <ActionLink href="/gimnasios">Ir a Gimnasios</ActionLink> : undefined}
              >
                Las facturas se emiten desde la ficha de cada gimnasio y aparecen acá.
              </EmptyState>
            )
          ) : (
            <TableCard
              title={`${invoices.length} ${invoices.length === 1 ? 'factura' : 'facturas'}`}
              description={invoices.length === 200 ? 'Se ven las 200 más nuevas. El CSV trae todas.' : undefined}
            >
              <TableHeader>
                <TableRow>
                  <TableHead>Gimnasio</TableHead>
                  <TableHead>Período</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  {/* Pagado = monto − saldo: se esconde hasta 1536 px para que Acciones entre al lado del menú. */}
                  <TableHead className="hidden text-right 2xl:table-cell">Pagado</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((invoice) => {
                  const late = isOverdue(invoice);
                  return (
                    <TableRow key={invoice.invoice_id} className="align-top">
                      <TableCell>
                        <GymCell id={invoice.gym_id} name={invoice.gym_name} />
                      </TableCell>
                      {/* En dos renglones: la tabla tiene que entrar al lado del menú en 1280 px. */}
                      <TableCell className="tabular-nums">
                        <span className="block">{formatDate(invoice.period_start)} –</span>
                        <span className="block">{formatDate(invoice.period_end)}</span>
                      </TableCell>
                      <TableCell className="tabular-nums">
                        <span className="grid gap-1">
                          {formatDate(invoice.due_date)}
                          {late && (
                            <span className="flex items-center gap-1 text-xs font-semibold text-destructive">
                              <AlertIcon className="size-3.5" />
                              Vencida
                            </span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(invoice.amount)}</TableCell>
                      <TableCell className="hidden text-right tabular-nums 2xl:table-cell">
                        {formatMoney(invoice.paid)}
                      </TableCell>
                      <TableCell className="text-right font-bold tabular-nums">
                        {formatMoney(invoice.balance)}
                      </TableCell>
                      <TableCell>
                        <StatusPill tone={late ? 'danger' : (STATUS_TONE[invoice.status] ?? 'neutral')}>
                          {STATUS[invoice.status] ?? invoice.status}
                        </StatusPill>
                        {invoice.arca_cae && (
                          <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                            CAE {invoice.arca_cae}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {canEdit ? (
                          <InvoiceActions
                            invoiceId={invoice.invoice_id}
                            status={invoice.status}
                            // Se compara el texto que manda Postgres: sin cuentas de plata en JavaScript.
                            hasPayments={invoice.paid !== '0.00'}
                          />
                        ) : (
                          <span className="text-muted-foreground">solo lectura</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </TableCard>
          )}
        </>
      )}
    </div>
  );
}
