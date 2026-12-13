import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDate } from '@gymbros/core';
import { readStaffText } from '@gymbros/crypto';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { ActionLink, EmptyState, Notice, PageHeader, Panel, TableCard } from '@/components/admin-ui';
import { TagIcon } from '@/components/status-icons';
import { promoSummary } from '@/lib/saas';
import { requirePlatformStaff } from '@/server/guard';
import { CreatePromo, PromoToggle } from './promo-forms';
import { codeChipClass, type Promo, PromoStatus, UsageMeter } from './promo-status';

export const metadata: Metadata = { title: 'Promociones' };

export default async function PromosPage() {
  const { supabase, platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'finance';

  const [promosResult, plansResult] = await Promise.all([
    supabase.rpc('admin_list_promo_codes'),
    canEdit
      ? supabase.from('saas_plans').select('code, name').eq('active', true).neq('code', 'free').order('sort_order')
      : Promise.resolve({ data: [] }),
  ]);
  // La nota interna viaja cifrada (D13): se descifra acá, en el servidor.
  const promos = ((promosResult.data as unknown as Promo[] | null) ?? []).map((p) => ({
    ...p,
    note: readStaffText(p.note),
  }));
  const plans = (plansResult.data ?? []) as { code: string; name: string }[];
  const activeCount = promos.filter((promo) => promo.active).length;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Negocio"
        title="Promociones"
        description="Códigos que el dueño pone al crear su gimnasio o después, en Plan GymBrOS."
      />

      {canEdit ? (
        <Panel
          title="Nuevo código"
          description="Elegí qué da y hasta cuándo sirve. Lo podés pausar cuando quieras."
          // En el celular la lista va primero; sin códigos, el formulario queda arriba (el vacío dice "creá el primero arriba").
          className={promos.length > 0 ? 'order-last md:order-none' : undefined}
        >
          <CreatePromo plans={plans} />
        </Panel>
      ) : (
        <Notice tone="info">Solo superadmin o finanzas pueden crear y pausar códigos.</Notice>
      )}

      {promosResult.error ? (
        <Notice tone="danger">
          No pudimos traer los códigos.{' '}
          <Link href="/promociones" className="font-semibold underline underline-offset-4">
            Probá de nuevo
          </Link>
          .
        </Notice>
      ) : promos.length === 0 ? (
        <EmptyState
          icon={<TagIcon />}
          title="Todavía no hay códigos"
          action={
            canEdit && (
              <ActionLink href="#promo-code" variant="brand">
                Crear el primero
              </ActionLink>
            )
          }
        >
          {canEdit
            ? 'Creá el primero arriba y pasáselo al dueño: lo usa al crear su gimnasio o en Plan GymBrOS.'
            : 'Cuando el equipo cree uno, aparece acá con sus usos.'}
        </EmptyState>
      ) : (
        <TableCard
          title="Códigos"
          description={`${promos.length} ${promos.length === 1 ? 'código' : 'códigos'} · ${activeCount} ${activeCount === 1 ? 'activo' : 'activos'}`}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Qué da</TableHead>
              <TableHead>Vence</TableHead>
              <TableHead>Usos</TableHead>
              <TableHead>Estado</TableHead>
              {canEdit && <TableHead>Acción</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {promos.map((promo) => (
              <TableRow key={promo.id}>
                <TableCell>
                  <Link
                    className={`${codeChipClass} transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
                    href={`/promociones/${promo.id}`}
                  >
                    {promo.code}
                  </Link>
                  {promo.note && (
                    <span className="mt-1 block max-w-56 truncate text-xs text-muted-foreground" title={promo.note}>
                      {promo.note}
                    </span>
                  )}
                </TableCell>
                <TableCell className="font-medium">{promoSummary(promo)}</TableCell>
                <TableCell className="tabular-nums">
                  {promo.expires_on ? formatDate(promo.expires_on) : <span className="text-muted-foreground">No vence</span>}
                </TableCell>
                <TableCell>
                  <UsageMeter promo={promo} />
                </TableCell>
                <TableCell>
                  <PromoStatus active={promo.active} />
                </TableCell>
                {canEdit && (
                  <TableCell>
                    <PromoToggle id={promo.id} active={promo.active} />
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </TableCard>
      )}
    </div>
  );
}
