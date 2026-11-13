import { cache } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';

/** Avisos sin leer (T39). La RLS ya limita a los propios. cache: la campanita y la barra de abajo lo piden en el mismo render. */
export const unreadCount = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  return count ?? 0;
});

/** Campanita con la cantidad de avisos sin leer. */
export async function NotificationBell() {
  const unread = await unreadCount();

  return (
    <Link
      href="/avisos"
      // Sin aria-label: el nombre sale del texto visible ("Avisos 3 sin leer"), así coincide con lo que se ve (WCAG 2.5.3).
      className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-sm shadow-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell aria-hidden className="size-4" />
      <span className="sr-only sm:not-sr-only">Avisos</span>
      {unread > 0 && (
        <span className="rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground">
          {unread}
          <span className="sr-only"> sin leer</span>
        </span>
      )}
    </Link>
  );
}
