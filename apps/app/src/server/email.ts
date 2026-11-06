import 'server-only';
import { Resend } from 'resend';
import { renderEmail } from '@gymbros/core/notifications';

/**
 * Manda un email con una plantilla de packages/core. Sin RESEND_API_KEY (local) no manda nada:
 * la Server Action muestra el link en pantalla para copiar. Nunca se loguea la dirección.
 */
export async function sendTemplateEmail(template: string, payload: Record<string, unknown>, to: string) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false as const };

  const message = renderEmail(template, payload);
  const resend = new Resend(key);
  const { error } = await resend.emails.send({
    from: process.env.EMAIL_FROM ?? 'GymBrOS <avisos@localhost>',
    to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
  return error ? { sent: false as const } : { sent: true as const };
}
