import 'server-only';
import { cookies } from 'next/headers';
import { ACTIVE_GYM_COOKIE, pickActiveGym } from '@/lib/active-gym';
import { getMyGyms } from '@/server/athlete';

/** Sus gimnasios y el activo en este dispositivo (null si todavía no tiene ninguno). */
export async function getActiveGym(options?: { invoices?: boolean }) {
  const [gyms, store] = await Promise.all([getMyGyms(options), cookies()]);
  return { gyms, active: pickActiveGym(gyms, store.get(ACTIVE_GYM_COOKIE)?.value) };
}

