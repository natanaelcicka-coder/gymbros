// Worker de avisos. Lo llama pg_cron (vía pg_net) cada minuto con
// Authorization: Bearer <CRON_SECRET>. Toma lotes de notification_deliveries mientras le queda tiempo,
// los envía por email (Resend) o push (Web Push) de a tandas y marca el resultado.
import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { Resend } from 'resend';
import { sendNotification, WebPushError } from 'web-push';
import { assertKeyRing, CryptoConfigError, decryptField } from '@gymbros/crypto';
import { renderEmail } from '@gymbros/core/notifications';
import { revealNoticePayload } from '@/server/notice-payload';
import { createSecretClient } from '@/server/privileged/supabase-secret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const SEND_TIMEOUT_MS = 10_000;
// Se reclaman lotes mientras quede tiempo; el lock de 2 min de svc_claim_deliveries dura más que la corrida.
const BUDGET_MS = 45_000;
const BATCH_SIZE = 50; // svc_claim_deliveries acepta hasta 200
// 5 envíos por tanda de al menos 1 s: ≤5/s, la mitad del límite de Resend (10/s por equipo).
const CHUNK_SIZE = 5;
const SEND_ENV = ['RESEND_API_KEY', 'EMAIL_FROM', 'VAPID_PRIVATE_KEY', 'NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_SUBJECT'];
// El worker corre cada minuto: un aviso a Sentry por hora, por instancia y por tipo alcanza y no se come la cuota.
// Clave fija por tipo: una lista de variables o un código de Resend distinto no dispara un aviso nuevo cada minuto.
const reportedAt = new Map<'config' | 'resend', number>();

type Db = ReturnType<typeof createSecretClient>;
type Delivery = {
  id: string;
  gym_id: string | null;
  user_id: string | null;
  gym_member_id: string | null;
  channel: string;
  template: string;
  payload: unknown;
};
type Result = { status: 'sent' | 'skipped'; providerId?: string };
// Resend rechaza por la cuenta (clave o cupo), no por el aviso: reintentar no sirve hasta que alguien la arregle.
const RESEND_ACCOUNT_ERRORS = [
  'invalid_api_key',
  'missing_api_key',
  'restricted_api_key',
  'suspended_api_key',
  'daily_quota_exceeded',
  'monthly_quota_exceeded',
];
// Resend manda la clave inválida como validation_error 400/401 y la suspendida o el dominio sin verificar como 403:
// el nombre solo no alcanza, y un validation_error 400 de un campo es un fallo normal (por eso se mira el mensaje).
const isAccountError = (e: { name: string; statusCode?: number | null; message?: string }) =>
  e.statusCode === 401 ||
  e.statusCode === 403 ||
  RESEND_ACCOUNT_ERRORS.includes(e.name) ||
  (e.name === 'validation_error' && /api key is invalid/i.test(e.message ?? ''));
class EmailBlockedError extends Error {}
// Estado de una corrida: el primer rechazo por la cuenta posterga el resto de los emails sin volver a llamar a Resend.
type Run = { emailBlocked?: string };

async function reportOncePerHour(key: 'config' | 'resend', message: string) {
  if (Date.now() - (reportedAt.get(key) ?? 0) <= 60 * 60 * 1000) return;
  reportedAt.set(key, Date.now());
  Sentry.captureMessage(message, 'error');
  await Sentry.flush(2000); // la función termina al responder: sin esto el aviso puede no salir
}

function authorized(req: Request) {
  const expected = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ''}`);
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  return !!process.env.CRON_SECRET && expected.length === got.length && timingSafeEqual(expected, got);
}

async function wantsChannel(db: Db, userId: string | null, channel: 'email' | 'push') {
  if (!userId) return true; // socio sin cuenta: solo email, sin preferencias guardadas
  const { data, error } = await db
    .from('notification_preferences')
    .select('email_enabled, push_enabled')
    .eq('user_id', userId)
    .maybeSingle();
  // Una lectura caída no es "sin preferencias": se reintenta, no se le manda a quien lo apagó.
  if (error) throw new Error(`prefs: ${error.code}`);
  if (!data) return true;
  return channel === 'email' ? data.email_enabled : data.push_enabled;
}

async function recipientEmail(db: Db, d: Delivery): Promise<string | null> {
  if (d.user_id) {
    const { data, error } = await db.auth.admin.getUserById(d.user_id);
    // 404 = la cuenta ya no existe (skipped); cualquier otro error es pasajero y se reintenta.
    if (error && error.code !== 'user_not_found') throw new Error(`auth: ${error.code ?? error.status}`);
    return data.user?.email ?? null;
  }
  if (d.gym_member_id && d.gym_id) {
    const { data, error } = await db
      .from('gym_members')
      .select('email_encrypted')
      .eq('id', d.gym_member_id)
      .eq('gym_id', d.gym_id)
      .maybeSingle();
    if (error) throw new Error(`member: ${error.code}`);
    return data?.email_encrypted ? decryptField(data.email_encrypted, 'email') : null;
  }
  return null;
}

// El permiso pudo cambiar desde que el worker tomó el lote.
async function stillAllowed(db: Db, id: string) {
  const { data, error } = await db.rpc('svc_delivery_allowed', { p_id: id });
  if (error) throw new Error(`recipient: ${error.code}`);
  return data === true;
}

async function deliverEmail(db: Db, d: Delivery): Promise<Result> {
  // En local y staging sin clave no se intenta (en producción el POST corta antes): el aviso queda skipped y en el log va solo el id.
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    console.warn('deliveries: email skipped (sin RESEND_API_KEY o EMAIL_FROM)', d.id);
    return { status: 'skipped' };
  }
  if (!(await wantsChannel(db, d.user_id, 'email'))) return { status: 'skipped' };
  const to = await recipientEmail(db, d);
  if (!to || !(await stillAllowed(db, d.id))) return { status: 'skipped' };
  const msg = renderEmail(d.template, revealNoticePayload(d).payload); // { subject, text, html } — sin datos de salud
  const resend = new Resend(process.env.RESEND_API_KEY);
  // Corte a los 10 s: un Resend colgado no puede comerse el lote. La idempotencyKey cubre el reintento.
  const { data, error } = await Promise.race([
    resend.emails.send(
      {
        from: process.env.EMAIL_FROM!,
        to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      },
      { idempotencyKey: `delivery-${d.id}` },
    ),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('resend: timeout')), SEND_TIMEOUT_MS)),
  ]);
  if (error) throw new (isAccountError(error) ? EmailBlockedError : Error)(`resend: ${error.name}`);
  return { status: 'sent', providerId: data?.id };
}

async function deliverPush(db: Db, d: Delivery): Promise<Result> {
  if (!d.user_id || !(await wantsChannel(db, d.user_id, 'push'))) return { status: 'skipped' };
  if (!process.env.VAPID_PRIVATE_KEY || !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !process.env.VAPID_SUBJECT) {
    console.warn('deliveries: push skipped (sin claves VAPID)', d.id);
    return { status: 'skipped' };
  }
  const { data: subs, error } = await db
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth_secret')
    .eq('user_id', d.user_id);
  if (error) throw new Error(`subs: ${error.code}`);
  if (!subs?.length) return { status: 'skipped' };

  // El push NUNCA lleva contenido sensible: el detalle se ve en la app.
  const payload = JSON.stringify({
    title: 'GymBrOS',
    body: 'Tenés un aviso nuevo',
    url: '/avisos',
  });
  let sent = 0;
  let lastError: unknown;
  for (const s of subs) {
    if (!(await stillAllowed(db, d.id))) break;
    try {
      await sendNotification(
        {
          endpoint: s.endpoint,
          keys: { p256dh: s.p256dh, auth: s.auth_secret },
        },
        payload,
        {
          TTL: 60 * 60 * 24,
          timeout: SEND_TIMEOUT_MS, // un endpoint que no responde no cuelga el lote
          vapidDetails: {
            subject: process.env.VAPID_SUBJECT!,
            publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
            privateKey: process.env.VAPID_PRIVATE_KEY!,
          },
        },
      );
      sent++;
    } catch (e) {
      // 404/410: la suscripción ya no existe → se borra
      if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) {
        await db.from('push_subscriptions').delete().eq('id', s.id);
      } else {
        // Un endpoint viejo roto no tumba el aviso: si otro teléfono lo recibió, reintentar lo duplicaría.
        lastError = e;
      }
    }
  }
  if (sent === 0 && lastError) throw lastError;
  return { status: sent > 0 ? 'sent' : 'skipped' };
}

async function processDelivery(db: Db, d: Delivery, run: Run): Promise<boolean> {
  try {
    if (d.channel === 'email' && run.emailBlocked) throw new EmailBlockedError(run.emailBlocked);
    const r = d.channel === 'email' ? await deliverEmail(db, d) : await deliverPush(db, d);
    const { error: completeError } = await db.rpc('svc_complete_delivery', {
      p_id: d.id,
      p_status: r.status,
      p_provider_message_id: r.providerId,
    });
    // Enviado pero sin marcar: queda en sending y se reintenta al vencer el lock. En el log, solo el id y el código.
    if (completeError) console.error('deliveries: complete failed', d.id, completeError.code);
    return !completeError;
  } catch (e) {
    // Sin datos personales en el error guardado
    const msg = e instanceof Error ? e.message.slice(0, 200) : 'error';
    if (e instanceof EmailBlockedError) run.emailBlocked = msg;
    const { error: completeError } = await db.rpc('svc_complete_delivery', {
      p_id: d.id,
      // deferred: vuelve a pendiente sin gastar un intento, trabado 1 min para que no lo traiga otro lote de esta corrida.
      p_status: e instanceof EmailBlockedError ? 'deferred' : 'failed',
      p_error: msg,
    });
    if (completeError) console.error('deliveries: complete failed', d.id, completeError.code);
    return false;
  }
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  // En producción no se reclama con la configuración incompleta: skipped es final y los avisos se perderían.
  // Quedan pendientes, Estado los muestra atrasados y salen solos al corregir la variable.
  const missing = process.env.VERCEL_ENV === 'production' ? SEND_ENV.filter((name) => !process.env[name]) : [];
  if (missing.length) {
    // Solo los nombres de las variables, nunca sus valores.
    await reportOncePerHour('config', `deliveries: falta configuración (${missing.join(', ')})`);
    return NextResponse.json({ error: 'misconfigured' }, { status: 500 });
  }
  // Sin llaves no se descifra el email de un socio sin cuenta: cada aviso gastaría sus intentos y quedaría failed.
  if (process.env.VERCEL_ENV === 'production') {
    try {
      assertKeyRing();
    } catch (e) {
      if (!(e instanceof CryptoConfigError)) throw e;
      await reportOncePerHour('config', 'deliveries: llaves de cifrado mal configuradas');
      return NextResponse.json({ error: 'misconfigured' }, { status: 500 });
    }
  }

  const db = createSecretClient();
  let claimed = 0;
  let ok = 0;
  const run: Run = {};
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  // No se reclama un lote que no llega a mandarse entero antes del corte (cada tanda dura al menos 1 s).
  while (elapsed() < BUDGET_MS - (BATCH_SIZE / CHUNK_SIZE) * 1000) {
    const { data, error } = await db.rpc('svc_claim_deliveries', { p_limit: BATCH_SIZE });
    if (error) {
      if (!claimed) return NextResponse.json({ error: 'claim_failed' }, { status: 500 });
      break;
    }
    const batch = (data ?? []) as Delivery[];
    claimed += batch.length;
    for (let i = 0; i < batch.length; i += CHUNK_SIZE) {
      // atajo: lo que no entra antes de maxDuration gasta un intento y se reclama al vencer el lock; bajar BATCH_SIZE si pasa seguido.
      if (elapsed() > BUDGET_MS) break;
      const [results] = await Promise.all([
        Promise.allSettled(batch.slice(i, i + CHUNK_SIZE).map((d) => processDelivery(db, d, run))),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      ok += results.filter((r) => r.status === 'fulfilled' && r.value).length;
    }
    // No se corta la corrida: los postergados quedan trabados un minuto y los push siguen saliendo.
    if (run.emailBlocked)
      await reportOncePerHour('resend', `deliveries: Resend rechaza los emails por la cuenta (${run.emailBlocked})`);
    if (batch.length < BATCH_SIZE) break; // la cola quedó vacía
  }
  return NextResponse.json({ claimed, ok });
}
