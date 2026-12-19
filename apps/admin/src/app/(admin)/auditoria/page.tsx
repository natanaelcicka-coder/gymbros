import type { Metadata } from 'next';
import Link from 'next/link';
import { formatDateTime } from '@gymbros/core';
import { readStaffText } from '@gymbros/crypto';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@gymbros/ui';
import { ActionLink, EmptyState, FilterChips, Notice, PageHeader, SearchBar, TableCard } from '@/components/admin-ui';
import { AlertIcon, ClockIcon } from '@/components/status-icons';
import { requirePlatformStaff } from '@/server/guard';

export const metadata: Metadata = { title: 'Auditoría' };

type Row = {
  id: string;
  action: string;
  gym_id: string | null;
  actor_kind: string;
  actor_user_id: string | null;
  // La RPC solo manda el motivo de las acciones del equipo de GymBrOS (actor_kind = platform).
  reason: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
};

// Atajos por prefijo de acción: la RPC busca por "contiene", así que "member." no trae "membership.".
const SHORTCUTS = [
  { q: '', label: 'Todo' },
  { q: 'admin.', label: 'Equipo GymBrOS' },
  { q: 'member.', label: 'Socios' },
  { q: 'staff.', label: 'Staff' },
  { q: 'payment.', label: 'Cobros' },
  { q: 'saas.', label: 'Suscripción' },
];

const ACTOR: Record<string, string> = { user: 'Usuario', platform: 'Equipo GymBrOS', system: 'Sistema' };

// Acciones que exponen o borran datos: se marcan para que salten a la vista al revisar.
const SENSITIVE = /contact_revealed|reveal_phone|access_grant|export\.|medical|\.void|revoke|member\.view/;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const { supabase } = await requirePlatformStaff();

  const { data, error } = await supabase.rpc('admin_audit_search', {
    p_query: q.length >= 2 ? q : (null as unknown as string),
    p_gym_id: null as unknown as string,
    p_limit: 100,
    p_offset: 0,
  });

  // Los motivos del equipo llegan cifrados (D13); lo viejo y las marcas del sistema, en claro.
  const rows = ((data as unknown as Row[] | null) ?? []).map((row) => ({ ...row, reason: readStaffText(row.reason) }));

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Personas"
        title="Auditoría"
        description="Cada acción que toca datos queda registrada durante un año; lo más viejo se borra solo. Ves las últimas 100."
      />

      <div className="grid gap-3">
        <SearchBar
          action="/auditoria"
          name="q"
          defaultValue={q}
          label="Buscar por acción"
          placeholder="member.view, staff.role…"
        />
        {q.length === 1 && <p className="text-xs text-muted-foreground">Escribí al menos 2 letras para filtrar.</p>}
        <FilterChips
          label="Atajos de auditoría"
          items={SHORTCUTS.map((s) => ({
            href: s.q ? `/auditoria?q=${encodeURIComponent(s.q)}` : '/auditoria',
            label: s.label,
            active: s.q ? q === s.q : q.length < 2,
          }))}
        />
      </div>

      {error && <Notice tone="danger">No pudimos traer la auditoría.</Notice>}

      {!error && rows.length === 0 ? (
        <EmptyState
          icon={<ClockIcon />}
          title="Sin registros."
          action={
            q ? (
              <ActionLink href="/auditoria" variant="outline">
                Ver todo
              </ActionLink>
            ) : undefined
          }
        >
          {q.length >= 2
            ? `No hay acciones que contengan “${q}”. Probá con otra palabra o mirá todo.`
            : 'Todavía no se registró ninguna acción. Aparecen acá a medida que se usa GymBrOS.'}
        </EmptyState>
      ) : (
        !error && (
          <TableCard
            title="Movimientos"
            description={`${rows.length} ${rows.length === 1 ? 'registro' : 'registros'}, del más nuevo al más viejo.`}
          >
            <TableHeader>
              <TableRow>
                <TableHead>Cuándo</TableHead>
                <TableHead>Acción</TableHead>
                <TableHead>Quién</TableHead>
                <TableHead>Gimnasio</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const sensitive = SENSITIVE.test(row.action);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(row.created_at)}</TableCell>
                    <TableCell>
                      <span className="grid gap-0.5">
                        <span
                          className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${
                            sensitive ? 'border-highlight/50 bg-highlight/10' : 'bg-muted'
                          }`}
                        >
                          {sensitive && <AlertIcon className="size-3.5 text-highlight" />}
                          {row.action}
                          {sensitive && <span className="sr-only"> (sensible)</span>}
                        </span>
                        {row.target_type && (
                          <span className="text-xs text-muted-foreground">sobre {row.target_type}</span>
                        )}
                        {row.reason && <span className="max-w-prose text-xs break-words">Motivo: {row.reason}</span>}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {ACTOR[row.actor_kind] ?? row.actor_kind}
                      {row.actor_user_id && (
                        <span title={row.actor_user_id} className="block font-mono text-xs text-muted-foreground">
                          <span className="sr-only">cuenta </span>
                          {row.actor_user_id.slice(0, 8)}…
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {row.gym_id ? (
                        <Link
                          href={`/gimnasios/${row.gym_id}`}
                          title={row.gym_id}
                          className="font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {row.gym_id.slice(0, 8)}…<span className="sr-only"> ver gimnasio</span>
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </TableCard>
        )
      )}
    </div>
  );
}
