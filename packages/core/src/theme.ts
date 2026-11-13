import { z } from 'zod';

// Tema elegido en este dispositivo. La cookie no lleva datos personales; 'system' sigue al celular.
export const THEME_COOKIE = 'gb-theme';
export const themeSchema = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof themeSchema>;

/** Valor de la cookie validado. Sin cookie o con algo raro, claro: decisión del dueño del 13/11 (la landing tiene colores fijos que no se revisaron en oscuro). */
export function parseTheme(value: string | undefined): Theme {
  return themeSchema.catch('light').parse(value);
}

// Mismos colores que --background claro y oscuro de @gymbros/ui/styles.css.
const BAR = { light: '#f4f4f1', dark: '#0b0b0b' } as const;

/** Color de la barra del sistema (viewport.themeColor) según el tema. */
export function themeColorFor(theme: Theme) {
  if (theme !== 'system') return BAR[theme];
  return [
    { media: '(prefers-color-scheme: light)', color: BAR.light },
    { media: '(prefers-color-scheme: dark)', color: BAR.dark },
  ];
}
