import 'server-only';
import { cookies } from 'next/headers';
import { parseTheme, THEME_COOKIE, type Theme } from '@gymbros/core';

/** Tema elegido en este dispositivo ('light' si no eligió o la cookie trae algo raro). */
export async function getTheme(): Promise<Theme> {
  return parseTheme((await cookies()).get(THEME_COOKIE)?.value);
}
