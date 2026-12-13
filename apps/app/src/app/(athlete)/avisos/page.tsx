import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertTriangle, BellOff, ChevronRight, Gift, Info, Users, Wallet } from 'lucide-react';
import { Button, cn } from '@gymbros/ui';
import { formatDateTime } from '@gymbros/core';
import { unreadCount } from '@/components/notification-bell';
import { describeNotice, type NoticeKind, type NoticeRow } from '@/lib/notices';
import { createClient } from '@/lib/supabase/server';
import { markAllRead, openNotice } from '@/server/actions/notifications';
import { revealNoticePayload } from '@/server/notice-payload';
import { getWorkspaces } from '@/server/workspaces';

export const metadata: Metadata = { title: 'Avisos' };

// El ícono acompaña al título, que ya dice qué pasó: nunca es lo único que informa.
const KIND: Record<NoticeKind, { Icon: typeof Info; box: string }> = {
  money: { Icon: Wallet, box: 'bg-brand text-brand-foreground' },
  alert: { Icon: AlertTriangle, box: 'bg-destructive/10 text-destructive' },
  people: { Icon: Users, box: 'bg-accent text-accent-foreground' },
  gift: { Icon: Gift, box: 'bg-brand text-brand-foreground' },
  info: { Icon: Info, box: 'bg-muted text-foreground' },
};

export default async function NotificationsPage() {
  const supabase = await createClient();
  const [{ data, error }, workspace, unread] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, gym_id, template, payload, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    getWorkspaces(),
    // El mismo número que la campanita: contar sobre los 50 de la lista dejaba avisos viejos sin leer para siempre.
    unreadCount(),
  ]);
  const rows = ((data ?? []) as NoticeRow[]).map(revealNoticePayload);
  // El gimnasio del aviso a su slug, de los gimnasios de la persona (como staff o como socio).
  const slugs = new Map(
    [...(workspace?.memberships ?? []), ...(workspace?.staff ?? [])].map((g) => [g.gym_id, g.slug] as const),
  );
  const slugOf = (gymId: string | null) => (gymId ? (slugs.get(gymId) ?? null) : null);

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-6 md:max-w-2xl md:py-8">
      <div className="grid gap-1">
        <Link className="inline-flex min-h-11 w-fit items-center text-sm underline md:hidden" href="/inicio">
          ← Inicio
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-0.5">
            <h1 className="text-2xl font-bold">Avisos</h1>
            <p className="text-sm text-muted-foreground">
              {unread === 0 ? 'Estás al día.' : `${unread} ${unread === 1 ? 'aviso sin leer' : 'avisos sin leer'}.`}
            </p>
          </div>
          {unread > 0 && (
            <form action={markAllRead}>
              <Button type="submit" variant="outline" size="sm">
                Marcar todo como leído
              </Button>
            </form>
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-2xl border border-destructive/40 p-4 text-sm text-destructive">
          No pudimos traer tus avisos. Probá de nuevo.
        </p>
      ) : rows.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-3xl border border-dashed p-8 text-center">
          <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-muted">
            <BellOff className="size-6 text-muted-foreground" />
          </span>
          <p className="font-semibold">No tenés avisos</p>
          <p className="text-sm text-muted-foreground">
            Acá te avisamos cuando se acerque un vencimiento o tu gimnasio te mande algo.
          </p>
        </div>
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => {
            const notice = describeNotice(row, slugOf);
            const { Icon, box } = KIND[notice.kind];
            const gymName = typeof row.payload?.gym_name === 'string' ? row.payload.gym_name : null;
            return (
              <li
                key={row.id}
                className={cn(
                  'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-3xl border bg-card p-4',
                  !row.read_at && 'border-brand/60 shadow-sm ring-1 ring-brand/40',
                )}
              >
                <span aria-hidden className={cn('grid size-10 place-items-center rounded-2xl', box)}>
                  <Icon className="size-5" />
                </span>
                <div className="grid min-w-0 gap-1">
                  <p className="flex items-start justify-between gap-2">
                    <span className="font-semibold leading-snug">{notice.title}</span>
                    {!row.read_at && (
                      <span className="mt-0.5 shrink-0 rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-brand-foreground">
                        Nuevo
                      </span>
                    )}
                  </p>
                  {notice.detail && (
                    <p className="text-sm leading-relaxed break-words text-muted-foreground">{notice.detail}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {gymName && <span className="font-medium text-foreground">{gymName} · </span>}
                    {formatDateTime(row.created_at)}
                  </p>
                </div>
                {notice.href && notice.cta && (
                  <form action={openNotice} className="col-span-2">
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="href" value={notice.href} />
                    <Button type="submit" variant="outline" className="w-full justify-between rounded-2xl">
                      {notice.cta}
                      <ChevronRight aria-hidden className="size-4" />
                    </Button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
