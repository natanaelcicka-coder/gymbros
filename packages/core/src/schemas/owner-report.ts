import { z } from 'zod';

// Informe al dueño: frecuencia del gimnasio y suscripción personal de cada dueño.
export const OWNER_REPORT_FREQUENCIES = ['weekly', 'monthly', 'off'] as const;

export const ownerReportFrequencySchema = z.object({
  gymId: z.uuid(),
  frequency: z.enum(OWNER_REPORT_FREQUENCIES),
});

export const ownerReportSubscriptionSchema = z.object({ gymId: z.uuid(), enabled: z.boolean() });
