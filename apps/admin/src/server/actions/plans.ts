'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

export type PlanState = { error?: string; ok?: string };

export const FEATURES = [
  'members',
  'memberships',
  'payments_registry',
  'checkin_qr',
  'medical_clearance',
  'reports',
  'csv_export',
  'member_import',
  'weekly_summary',
  'multi_branch',
] as const;

const HUMAN: Record<string, string> = {
  INVALID_INPUT: 'Revisá los datos.',
  NOT_FOUND: 'No encontramos ese plan.',
  FORBIDDEN: 'Solo un superadmin puede tocar los planes.',
  MFA_REQUIRED: 'Volvé a verificar el segundo factor.',
};

const limit = (value: FormDataEntryValue | null) => {
  const text = String(value ?? '').trim();
  return text ? Number(text) : null;
};

export async function savePlanAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ code: z.string().min(1), reason: z.string().trim().min(5, 'El motivo necesita 5 caracteres.') })
    .safeParse({ code: formData.get('code'), reason: formData.get('reason') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const price = Number(String(formData.get('price') ?? '').replace(',', '.'));
  if (!Number.isFinite(price) || price < 0) return { error: 'Precio inválido.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('admin_update_saas_plan', {
    p_code: parsed.data.code,
    p_max_active_members: limit(formData.get('maxMembers')) as unknown as number,
    p_max_staff: limit(formData.get('maxStaff')) as unknown as number,
    p_max_branches: limit(formData.get('maxBranches')) as unknown as number,
    p_monthly_price: price,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: HUMAN[error.message ?? ''] ?? 'No pudimos guardar el plan.' };

  revalidatePath('/planes');
  return { ok: 'Plan guardado.' };
}

export async function saveFeaturesAction(_prev: PlanState, formData: FormData): Promise<PlanState> {
  const parsed = z
    .object({ code: z.string().min(1), reason: z.string().trim().min(5, 'El motivo necesita 5 caracteres.') })
    .safeParse({ code: formData.get('code'), reason: formData.get('reason') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const enabled = new Set(formData.getAll('feature').map(String));
  const supabase = await createClient();

  for (const feature of FEATURES) {
    const { error } = await supabase.rpc('admin_set_plan_feature', {
      p_plan_code: parsed.data.code,
      p_feature: feature,
      p_enabled: enabled.has(feature),
      p_reason: parsed.data.reason,
    });
    if (error) return { error: HUMAN[error.message ?? ''] ?? 'No pudimos guardar las funciones.' };
  }

  revalidatePath('/planes');
  return { ok: 'Funciones guardadas.' };
}
