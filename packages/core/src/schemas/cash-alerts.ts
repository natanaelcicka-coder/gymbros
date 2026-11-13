import { z } from 'zod';

// Alertas de caja: los umbrales del dueño, con los mismos rangos que gym_cash_alert_settings.
export const cashAlertSettingsSchema = z.object({
  gymId: z.uuid(),
  voidCount: z.coerce.number().int().min(2).max(50),
  voidDays: z.coerce.number().int().min(1).max(60),
  discountPercent: z.coerce.number().int().min(1).max(99),
  lateDays: z.coerce.number().int().min(1).max(365),
});
