import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { blindIndex, normalizePhone, rethrowConfigError } from '@gymbros/crypto';
import { formatMemberNumber, formatMoney } from '@gymbros/core';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { AccessBadge } from '@/components/access-badge';
import { Avatar } from '@/components/avatar';
import { createClient } from '@/lib/supabase/server';
import { memberAvatarUrls } from '@/server/avatars';
import { getWorkspaces } from '@/server/workspaces';
import { MemberSearch } from './member-search';

export const metadata: Metadata = { title: 'Socios' };

type Row = {
  gym_member_id: string;
  member_number: number;
  display_name: string;
  phone_hint: string | null;
  linked: boolean;
  status: string;
  access_status: string;
  medical_valid: boolean;
  balance_due: string | null;
  last_checkin_at: string | null;
};

const PAGE_SIZE = 30;

/** Si lo que se escribió parece un teléfono, se busca por índice ciego (02 §5.2). */
function asPhoneHmac(query: string): string | null {
  try {
    return blindIndex(normalizePhone(query).indexKey);
  } catch (error) {
    rethrowConfigError(error);
    return null;
  }
}

export default async function MembersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; estado?: string; filtro?: string; page?: string }>;
}) {
  const { slug } = await params;
  const { q = '', estado = 'active', filtro = '', page = '1' } = await searchParams;

  const workspace = await getWorkspaces();
  const gym = workspace?.staff.find((s) => s.slug === slug);
  if (!gym) notFound();
  const isOwner = gym.role === 'owner';
  const isTrainer = gym.role === 'trainer';
  // El entrenador no ve plata: el filtro de deuda no aplica para él (la RPC además lo rechaza).
  const filter = filtro === 'apto' || (filtro === 'deuda' && !isTrainer) ? filtro : null;

  const supabase = await createClient();
  const { data: accessData } = await supabase.rpc('my_gym_access', { p_gym_id: gym.gym_id });
  const writable = (accessData as { writable?: boolean } | null)?.writable !== false;

  const query = q.trim();
  const hmac = query.length >= 6 ? asPhoneHmac(query) : null;
  const offset = (Math.max(1, Number(page) || 1) - 1) * PAGE_SIZE;

  const { data, error } = await supabase.rpc('search_gym_members', {
    p_gym_id: gym.gym_id,
    // Un número de socio (#7) puede tener un solo dígito; un nombre necesita dos letras.
    p_query: (hmac ? null : query.length >= 2 || /^#?\d+$/.test(query) ? query : null) as unknown as string,
    p_phone_hmac: hmac as unknown as string,
    p_status: estado === 'archived' ? 'archived' : 'active',
    p_limit: PAGE_SIZE,
    p_offset: offset,
    // "Apto" trae los vencidos; al dueño también los que vencen en 30 días (es dato de salud).
    p_filter: filter as unknown as string,
  });

  const rows = (data as unknown as Row[] | null) ?? [];
  const avatars = await memberAvatarUrls(
    supabase,
    gym.gym_id,
    rows.filter((row) => row.linked).map((row) => row.gym_member_id),
  );

  const base = `/panel/${slug}/socios`;
  const withParams = (next: Record<string, string>) => {
    const merged: Record<string, string> = {
      ...(query ? { q: query } : {}),
      ...(estado !== 'active' ? { estado } : {}),
      ...(filtro ? { filtro } : {}),
      ...next,
    };
    // Un valor vacío borra el parámetro: así "Todos" saca el filtro en vez de heredarlo.
    const params = new URLSearchParams(Object.entries(merged).filter(([, value]) => value !== ''));
    return `${base}${params.size ? `?${params.toString()}` : ''}`;
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Socios</h1>
        {writable ? (
          <Button asChild>
            <Link href={`${base}/nuevo`}>Cargar socio</Link>
          </Button>
        ) : (
          <span
            aria-disabled
            title="El gimnasio está suspendido: no se pueden cargar socios."
            className="rounded-md border px-3 py-2 text-sm text-muted-foreground"
          >
            Cargar socio (suspendido)
          </span>
        )}
      </div>

      <MemberSearch slug={slug} initial={query} />

      <div className="flex flex-wrap gap-2 text-sm">
        {[
          { id: '', label: 'Todos' },
          ...(isTrainer ? [] : [{ id: 'deuda', label: 'Con deuda' }]),
          { id: 'apto', label: isOwner ? 'Apto vencido o por vencer' : 'Apto vencido' },
        ].map((item) => (
          <Link
            key={item.id || 'todos'}
            href={withParams({ filtro: item.id, page: '1' })}
            className={`rounded-md border px-2.5 py-1 ${filtro === item.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
          >
            {item.label}
          </Link>
        ))}
        <span className="mx-1 text-muted-foreground">·</span>
        {[
          { id: 'active', label: 'Activos' },
          { id: 'archived', label: 'Archivados' },
        ].map((item) => (
          <Link
            key={item.id}
            href={withParams({ estado: item.id, page: '1' })}
            className={`rounded-md border px-2.5 py-1 ${estado === item.id ? 'bg-accent font-medium' : 'hover:bg-accent'}`}
          >
            {item.label}
          </Link>
        ))}
      </div>

      {error && <p className="text-sm text-destructive">No pudimos buscar. Probá de nuevo.</p>}

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query ? `No encontramos a nadie con “${query}”.` : 'Todavía no cargaste socios.'}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>N°</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Acceso</TableHead>
              <TableHead>Teléfono</TableHead>
              <TableHead>Deuda</TableHead>
              <TableHead>Último ingreso</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.gym_member_id}>
                <TableCell className="font-mono text-muted-foreground">{formatMemberNumber(row.member_number)}</TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-2">
                    <Avatar name={row.display_name} url={avatars.get(row.gym_member_id)} className="size-8 text-xs" />
                    <Link className="underline" href={`${base}/${row.gym_member_id}`}>
                      {row.display_name}
                    </Link>
                  </span>
                  {row.linked && <span className="ml-2 text-xs text-muted-foreground">tiene app</span>}
                </TableCell>
                <TableCell>
                  <AccessBadge status={row.access_status} />
                </TableCell>
                <TableCell>{row.phone_hint ? `•••• ${row.phone_hint}` : '—'}</TableCell>
                <TableCell>
                  {row.balance_due && Number(row.balance_due) > 0 ? formatMoney(row.balance_due) : '—'}
                </TableCell>
                <TableCell>
                  {row.last_checkin_at ? new Date(row.last_checkin_at).toLocaleDateString('es-AR') : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <div className="flex items-center gap-3 text-sm">
        {offset > 0 && (
          <Link className="underline" href={withParams({ page: String(Number(page) - 1) })}>
            Anterior
          </Link>
        )}
        {rows.length === PAGE_SIZE && (
          <Link className="underline" href={withParams({ page: String(Number(page) + 1) })}>
            Siguiente
          </Link>
        )}
      </div>
    </div>
  );
}
