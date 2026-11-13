import 'server-only';
import { cache } from 'react';
import type { GymPlan } from '@/lib/gym-plan';
import { createClient } from '@/lib/supabase/server';

/** Funciones y uso del plan del gimnasio (my_gym_plan). null si la RPC falla. */
export const getGymPlan = cache(async (gymId: string): Promise<GymPlan | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc('my_gym_plan', { p_gym_id: gymId });
  return (data as unknown as GymPlan | null) ?? null;
});
