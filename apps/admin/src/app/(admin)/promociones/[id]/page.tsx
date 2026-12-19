import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatDate, formatDateTime } from '@gymbros/core';
import { readStaffText } from '@gymbros/crypto';
import { TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@gymbros/ui';
import { BackLink, EmptyState, Notice, PageHeader, StatTile, TableCard } from '@/components/admin-ui';
import { BuildingIcon } from '@/components/status-icons';
import { promoSummary } from '@/lib/saas';
import { requirePlatformStaff } from '@/server/guard';
import { GymCell } from '../../gimnasios/gym-pills';
import { PromoToggle } from '../promo-forms';
import { codeChipClass, type Promo, PromoStatus, usesPercent } from '../promo-status';

export const metadata: Metadata = { title: 'Código de promoción' };

type Redemption = { gym_id: string; gym_name: string; slug: string; redeemed_at: string };

export default async function PromoDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, platformRole } = await requirePlatformStaff();
  const canEdit = platformRole === 'superadmin' || platformRole === 'finance';

  const [redemptionsResult, promosResult] = await Promise.all([
    supabase.rpc('admin_promo_redemptions', { p_id: id }),
    // atajo: no hay RPC de un solo código; la lista completa alcanza mientras sean decenas.
    supabase.rpc('admin_list_promo_codes'),
  ]);
  const found = ((promosResult.data as unknown as Promo[] | null) ?? []).find((row) => row.id === id);
  if (redemptionsResult.error || !found) notFound();
  const promo = { ...found, note: readStaffText(found.note) };
  const redemptions = (redemptionsResult.data as unknown as Redemption[] | null) ?? [];

  return (
    <div className="grid gap-6">
      <BackLink href="/promociones">Promociones</BackLink>

      <PageHeader
        eyebrow="Negocio"
        title={
          <span className={cn(codeChipClass, 'inline-block max-w-full break-all px-3 text-2xl sm:text-3xl')}>
            {promo.code}
          </span>
        }
        description={promoSummary(promo)}
        actions={
          <>
            <PromoStatus active={promo.active} />
            {canEdit && <PromoToggle id={promo.id} active={promo.active} />}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile
          tone="hero"
          label="Usos"
          value={promo.redemptions}
          hint={promo.max_redemptions ? `de ${promo.max_redemptions} posibles` : 'Sin cupo de usos'}
        >
          {promo.max_redemptions && (
            <div aria-hidden className="h-2 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-brand" style={{ width: `${usesPercent(promo)}%` }} />
            </div>
          )}
        </StatTile>
        <StatTile
          label="Vence"
          value={<span className="text-2xl">{promo.expires_on ? formatDate(promo.expires_on) : 'No vence'}</span>}
        />
        <StatTile
          label="Último uso"
          value={
            <span className="text-2xl">
              {promo.last_redeemed_at ? formatDateTime(promo.last_redeemed_at) : 'Todavía no'}
            </span>
          }
        />
      </div>

      {promo.note && (
        <Notice tone="info">
          <span className="font-semibold">Nota interna:</span> {promo.note}
        </Notice>
      )}

      {redemptions.length === 0 ? (
        <EmptyState icon={<BuildingIcon />} title="Ningún gimnasio usó este código todavía.">
          Cuando un dueño lo ponga al crear su gimnasio o en Plan GymBrOS, aparece acá.
        </EmptyState>
      ) : (
        <TableCard
          title="Gimnasios que lo usaron"
          description={`${redemptions.length} ${redemptions.length === 1 ? 'gimnasio' : 'gimnasios'}`}
        >
          <TableHeader>
            <TableRow>
              <TableHead>Gimnasio</TableHead>
              <TableHead className="text-right">Usado el</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {redemptions.map((row) => (
              <TableRow key={row.gym_id}>
                <TableCell>
                  <GymCell id={row.gym_id} name={row.gym_name} slug={row.slug} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatDateTime(row.redeemed_at)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </TableCard>
      )}
    </div>
  );
}
