import { z } from 'zod';

// Avisos automáticos (P6): los mismos rangos y el mismo filtro que valida la RPC set_auto_rule.
export const AUTO_RULES = ['inactive', 'welcome'] as const;
export type AutoRule = (typeof AUTO_RULES)[number];

// Lo usa el formulario como valor inicial: sin fila en la base la regla está apagada y no hace falta en SQL.
export const AUTO_RULE_DEFAULTS: Record<AutoRule, { days: number; message: string }> = {
  inactive: {
    days: 14,
    message: '¡Hola {nombre}! Hace {dias} días que no te vemos por el gimnasio. Te esperamos cuando quieras.',
  },
  welcome: {
    days: 7,
    message:
      '¡Hola {nombre}! Ya pasaron {dias} días desde que te sumaste. Vení a entrenar cuando quieras: te esperamos.',
  },
};

// Lo firma la app: sin links (tampoco dominios sueltos como algo.com.ar), emails ni montos con signo.
// Es el mismo filtro que valida set_auto_rule en SQL.
export const AUTO_RULE_FORBIDDEN = /[<>$@]|http|www\.|[a-z0-9-]{2,}\.[a-z]{2,}/i;

export const autoRuleSchema = z.object({
  gymId: z.uuid({ error: 'Revisá los datos.' }),
  rule: z.enum(AUTO_RULES, { error: 'Revisá los datos.' }),
  enabled: z.boolean(),
  days: z.coerce
    .number()
    .int('Elegí una cantidad entera de días.')
    .min(3, 'Elegí entre 3 y 90 días.')
    .max(90, 'Elegí entre 3 y 90 días.'),
  message: z
    .string()
    .trim()
    .min(10, 'El mensaje necesita al menos 10 caracteres.')
    .max(280, 'El mensaje tiene hasta 280 caracteres.')
    .refine((value) => !AUTO_RULE_FORBIDDEN.test(value), 'No escribas links ni páginas (como algo.com), emails ni montos con $.'),
});

export type AutoRuleInput = z.infer<typeof autoRuleSchema>;
