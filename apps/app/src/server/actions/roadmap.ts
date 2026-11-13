'use server';

import { revalidatePath } from 'next/cache';
import { roadmapVoteSchema } from '@gymbros/core';
import { toUserError } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

export type VoteState = { error?: string };

export async function voteAction(_prev: VoteState, formData: FormData): Promise<VoteState> {
  const parsed = roadmapVoteSchema.safeParse({ gymId: formData.get('gymId'), optionId: formData.get('optionId') });
  if (!parsed.success) return { error: 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('cast_roadmap_vote', {
    p_gym_id: parsed.data.gymId,
    p_option_id: parsed.data.optionId,
  });
  if (error) return { error: toUserError(error).message };

  revalidatePath('/panel/[slug]/que-construimos', 'page');
  return {};
}
