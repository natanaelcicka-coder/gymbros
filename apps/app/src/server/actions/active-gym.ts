'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { safeNextPath } from '@gymbros/core';
import { ACTIVE_GYM_COOKIE } from '@/lib/active-gym';
import { getWorkspaces } from '@/server/workspaces';

const schema = z.object({ gymId: z.uuid(), next: z.string().max(200).optional() });

/** Elige el gimnasio activo en este dispositivo. Solo se acepta uno donde la persona es socia. */
export async function setActiveGym(formData: FormData): Promise<void> {
  const parsed = schema.safeParse({ gymId: formData.get('gymId'), next: formData.get('next') ?? undefined });
  if (!parsed.success) return;
  const workspace = await getWorkspaces();
  if (!workspace?.memberships.some((m) => m.gym_id === parsed.data.gymId)) return;

  (await cookies()).set(ACTIVE_GYM_COOKIE, parsed.data.gymId, {
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365,
  });
  if (parsed.data.next) redirect(safeNextPath(parsed.data.next));
}
