'use server';

import { revalidatePath } from 'next/cache';
import { autoRuleSchema } from '@gymbros/core';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type AutoRuleState = { ok?: boolean; error?: string };

export async function saveAutoRuleAction(_prev: AutoRuleState, formData: FormData): Promise<AutoRuleState> {
  const parsed = autoRuleSchema.safeParse({
    gymId: formData.get('gymId'),
    rule: formData.get('rule'),
    enabled: formData.get('enabled') === 'on',
    days: formData.get('days'),
    message: String(formData.get('message') ?? ''),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('set_auto_rule', {
    p_gym_id: parsed.data.gymId,
    p_rule: parsed.data.rule,
    p_enabled: parsed.data.enabled,
    p_days: parsed.data.days,
    p_message: parsed.data.message,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel/[slug]/avisos-automaticos', 'page');
  return { ok: true };
}
