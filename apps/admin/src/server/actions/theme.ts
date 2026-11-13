'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { THEME_COOKIE, themeSchema } from '@gymbros/core';

/** Guarda el tema (Automático, Claro u Oscuro) en este dispositivo y vuelve a la misma pantalla. */
export async function setThemeAction(formData: FormData): Promise<void> {
  const parsed = themeSchema.safeParse(formData.get('theme'));
  if (!parsed.success) return;
  (await cookies()).set(THEME_COOKIE, parsed.data, {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365,
  });
  // La clase de <html> y el themeColor salen del root layout: hay que volver a renderizarlo.
  revalidatePath('/', 'layout');
}
