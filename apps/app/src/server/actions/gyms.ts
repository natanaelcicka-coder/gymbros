'use server';

import { redirect } from 'next/navigation';
import { createGymSchema } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { toUserError } from '@/lib/errors';

export type CreateGymState = { error?: string };

const field = (formData: FormData, key: string) =>
  typeof formData.get(key) === 'string' ? String(formData.get(key)) : '';

export async function createGymAction(_prev: CreateGymState, formData: FormData): Promise<CreateGymState> {
  const parsed = createGymSchema.safeParse({
    name: field(formData, 'name'),
    slug: field(formData, 'slug'),
    branchName: field(formData, 'branchName'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Revisá los datos.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('create_gym', {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_branch_name: parsed.data.branchName,
  });
  // SLUG_TAKEN y FREE_PLAN_ALREADY_USED ya tienen su mensaje en lib/errors.
  if (error) return { error: toUserError(error).message };

  redirect(`/panel/${parsed.data.slug}`);
}
