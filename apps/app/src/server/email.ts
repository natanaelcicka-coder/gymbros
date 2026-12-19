import 'server-only';
import { Resend } from 'resend';
import { renderEmail } from '@gymbros/core/notifications';

const SEND_TIMEOUT_MS = 10_000;

/**
 * Manda un email con una plantilla de packages/core. Sin RESEND_API_KEY (local) no manda nada:
 * la Server Action muestra el link en pantalla para copiar. Nunca se loguea la dirección.
 */
export async function sendTemplateEmail(template: string, payload: Record<string, unknown>, to: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false as const };

  const message = renderEmail(template, payload);
  const resend = new Resend(key);
  // Corte a los 10 s, igual que el worker: con Resend colgado la acción no queda esperando y la pantalla muestra el link para copiar.
  const result = await Promise.race([
    resend.emails.send({
      from: process.env.EMAIL_FROM ?? 'GymBrOS <avisos@localhost>',
      to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), SEND_TIMEOUT_MS)),
  ]);
  return result && !result.error ? { sent: true as const } : { sent: false as const };
}
