'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';
import { qrDataUrl } from '@/server/qr';

export type CheckinState = { error?: string; ok?: boolean };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

/** Check-in manual desde la ficha: el socio no tiene app o no puede escanear. */
export async function manualCheckinAction(_prev: CheckinState, formData: FormData): Promise<CheckinState> {
  const parsed = z
    .object({ gymId: z.uuid(), memberId: z.uuid(), branchId: z.union([z.uuid(), z.literal('')]).optional() })
    .safeParse({
      gymId: field(formData, 'gymId'),
      memberId: field(formData, 'memberId'),
      branchId: field(formData, 'branchId'),
    });
  if (!parsed.success) return { error: 'No pudimos identificar al socio.' };

  const supabase = await createClient();

  // Si no eligen sucursal, se usa la primera activa del gimnasio.
  let branchId = parsed.data.branchId;
  if (!branchId) {
    const { data } = await supabase
      .from('gym_branches')
      .select('id')
      .eq('gym_id', parsed.data.gymId)
      .eq('active', true)
      .order('name')
      .limit(1)
      .maybeSingle();
    branchId = data?.id;
  }
  if (!branchId) return { error: 'El gimnasio no tiene sucursales activas.' };

  const { error } = await supabase.rpc('checkin_manual', {
    p_gym_id: parsed.data.gymId,
    p_gym_member_id: parsed.data.memberId,
    p_branch_id: branchId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel');
  return { ok: true };
}

export type KioskToken = { qr?: string; error?: string };

const BLOCKED = new Set(['GYM_OVER_LIMIT', 'GYM_NOT_WRITABLE']);
const CHECKIN_UNAVAILABLE = 'El check-in no está disponible ahora. Pedile a la recepción que registre tu ingreso.';
export type RecentCheckin = {
  display_name: string;
  access_status: string;
  created_at: string;
  medical_valid?: boolean;
};

/** El kiosco pide un token nuevo cada 30 s y lo dibuja (T35). */
export async function issueTokenAction(gymId: string, branchId: string): Promise<KioskToken> {
  const parsed = z.object({ gymId: z.uuid(), branchId: z.uuid() }).safeParse({ gymId, branchId });
  if (!parsed.success) return { error: 'Elegí una sucursal.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('issue_checkin_token', { p_branch_id: parsed.data.branchId });
  if (error) {
    // La pantalla de la entrada la leen los socios: no se muestra la situación del gimnasio con GymBrOS.
    const { code, message } = toUserError(error);
    return { error: BLOCKED.has(code) ? CHECKIN_UNAVAILABLE : message };
  }

  const token = (data as { token?: string } | null)?.token;
  if (!token) return { error: 'No pudimos generar el código.' };
  return { qr: await qrDataUrl(`/c/${token}`) };
}

/** Últimos ingresos de la sucursal para mostrar en grande. */
export async function recentCheckinsAction(branchId: string): Promise<RecentCheckin[]> {
  if (!z.uuid().safeParse(branchId).success) return [];
  const supabase = await createClient();
  const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data } = await supabase.rpc('recent_checkins', { p_branch_id: branchId, p_since: since });
  return (data as RecentCheckin[] | null) ?? [];
}
