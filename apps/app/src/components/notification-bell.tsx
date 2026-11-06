import Link from 'next/link';
import { Bell } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';

/** Campanita con la cantidad de avisos sin leer (T39). La RLS ya limita a los propios. */
export async function NotificationBell() {
  const supabase = await createClient();
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  const unread = count ?? 0;

  return (
    <Link
      href="/avisos"
      className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-sm shadow-sm hover:bg-accent"
      aria-label={unread > 0 ? `Avisos: ${unread} sin leer` : 'Avisos'}
    >
      <Bell aria-hidden className="size-4" />
      <span className="sr-only sm:not-sr-only">Avisos</span>
      {unread > 0 && (
        <span className="rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground">{unread}</span>
      )}
    </Link>
  );
}
