import { BADGE_NAME, badgeLevelLabel, formatDate, formatMoney, isBadge } from '@gymbros/core';

/** Lo que llega de la tabla notifications (la RLS ya limita a los propios). */
export type NoticeRow = {
  id: string;
  gym_id: string | null;
  template: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

export type NoticeKind = 'money' | 'alert' | 'people' | 'gift' | 'info';

export type Notice = {
  title: string;
  /** Una oración que dice qué pasó y qué hacer. */
  detail: string | null;
  /** Ruta interna a donde se resuelve; null si no hay nada que hacer. */
  href: string | null;
  cta: string | null;
  kind: NoticeKind;
};

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
const isoDate = (value: unknown) => {
  const v = text(value);
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : v;
};
const amount = (value: unknown) => {
  const v = typeof value === 'number' ? String(value) : text(value);
  return v && /^\d+(\.\d+)?$/.test(v) ? formatMoney(v) : null;
};
// El slug viaja en el aviso o sale del gimnasio del aviso; solo letras, números y guiones (no se arma una ruta rara).
const safeSlug = (value: unknown) => {
  const v = text(value);
  return v && /^[a-z0-9-]+$/.test(v) ? v : null;
};

/**
 * Título, detalle y destino de un aviso. `slugOf` resuelve el gimnasio del aviso a su slug (de los gimnasios de la
 * persona): así los avisos viejos, que no traen el slug, también llevan a su pantalla.
 */
export function describeNotice(row: NoticeRow, slugOf: (gymId: string | null) => string | null): Notice {
  const p = row.payload ?? {};
  const gym = text(p.gym_name);
  const slug = safeSlug(p.slug) ?? slugOf(row.gym_id);
  const panel = (path: string) => (slug ? `/panel/${slug}${path}` : null);
  const plan = text(p.plan_name);

  switch (row.template) {
    case 'badge_earned.v1': {
      const level = typeof p.level === 'number' && Number.isInteger(p.level) && p.level > 0 ? p.level : null;
      const what = isBadge(p.badge)
        ? `${BADGE_NAME[p.badge]}${level ? `: ${badgeLevelLabel(p.badge, level)}` : ''}`
        : 'Nueva insignia';
      return {
        title: '¡Ganaste una insignia!',
        detail: `${gym ? `En ${gym}: ` : ''}${what}.`,
        href: '/inicio#insignias',
        cta: 'Ver mis insignias',
        kind: 'gift',
      };
    }
    case 'invoice_due_soon.v1':
      return {
        title: 'Tu cuota está por vencer',
        detail: `${gym ? `En ${gym}, vence` : 'Vence'} el ${isoDate(p.due_date) ?? 'próximo vencimiento'}. Mirá cómo pagarla.`,
        href: '/inicio#renovar',
        cta: 'Ver cómo pagar',
        kind: 'money',
      };
    case 'invoice_overdue.v1':
      return {
        title: 'Tenés una cuota vencida',
        detail: `${gym ? `En ${gym}, venció` : 'Venció'} el ${isoDate(p.due_date) ?? 'último vencimiento'}. Pagala para seguir entrando sin problemas.`,
        href: '/cuotas',
        cta: 'Ver mis cuotas',
        kind: 'alert',
      };
    case 'price_increase.v1': {
      const price = amount(p.amount);
      return {
        title: 'Cambió el precio de tu plan',
        detail: [
          plan ? `Tu plan ${plan}` : 'Tu plan',
          price ? `pasa a ${price}` : 'cambia de precio',
          isoDate(p.valid_from) ? `desde el ${isoDate(p.valid_from)}.` : 'desde la próxima cuota.',
        ].join(' '),
        href: '/cuotas',
        cta: 'Ver mis cuotas',
        kind: 'money',
      };
    }
    case 'membership_cancelled.v1':
      return {
        title: 'Registramos la baja de tu plan',
        detail: `${plan ? `El plan ${plan}` : 'Tu plan'} deja de cobrarse${isoDate(p.effective_date) ? ` desde el ${isoDate(p.effective_date)}` : ''}. Si fue un error, hablá con la recepción.`,
        href: null,
        cta: null,
        kind: 'info',
      };
    case 'plan_changed.v1': {
      const price = amount(p.amount);
      return {
        title: 'Cambió tu plan',
        detail: `Ahora tenés ${plan ? `el plan ${plan}` : 'otro plan'}${price ? ` (${price})` : ''}${text(p.effective_from) ? `, desde el ${text(p.effective_from)}` : ''}.`,
        href: '/inicio',
        cta: 'Ver mi cuota',
        kind: 'info',
      };
    }
    case 'gym_join_request.v1': {
      const who = text(p.member_name);
      return {
        title: 'Nuevo pedido de ingreso',
        detail: `${who ?? 'Alguien'} pidió sumarse${gym ? ` a ${gym}` : ''}. Aceptalo o rechazalo desde Solicitudes.`,
        href: panel('/solicitudes'),
        cta: 'Ver la solicitud',
        kind: 'people',
      };
    }
    case 'member_invite.v1': {
      const path = text(p.path);
      return {
        title: 'Te invitaron a un gimnasio',
        detail: `${gym ?? 'Un gimnasio'} te invitó a vincularte con tu cuenta.`,
        href: path && /^\/i\/[A-Za-z0-9_-]+$/.test(path) ? path : null,
        cta: 'Ver la invitación',
        kind: 'people',
      };
    }
    case 'staff_invite.v1':
      return { title: 'Te invitaron al equipo', detail: gym, href: null, cta: null, kind: 'people' };
    case 'support_access.v1': {
      const minutes = typeof p.minutes === 'number' ? p.minutes : null;
      return {
        title: 'Acceso de soporte',
        detail: `El equipo de GymBrOS entró a ${gym ?? 'tu gimnasio'}${minutes ? ` por ${minutes} minutos` : ''}${text(p.reason) ? `: ${text(p.reason)}` : ''}.`,
        href: null,
        cta: null,
        kind: 'alert',
      };
    }
    case 'owner_weekly_summary.v1':
      return {
        title: 'Resumen semanal',
        detail: gym ? `Cómo le fue a ${gym} en los últimos 7 días.` : null,
        href: panel('/reportes'),
        cta: 'Ver reportes',
        kind: 'info',
      };
    case 'owner_report.v1':
      return {
        title: 'Tu informe está listo',
        detail: gym ? `El informe de ${gym} con los números del período.` : null,
        href: panel('/reportes/informe'),
        cta: 'Ver el informe',
        kind: 'info',
      };
    case 'gym_status_changed.v1':
      return {
        title: 'Cambió el estado del gimnasio',
        detail: `${gym ?? 'Tu gimnasio'} cambió de estado. Si no sabés por qué, escribinos.`,
        href: panel(''),
        cta: 'Abrir el panel',
        kind: 'alert',
      };
    case 'trial_ending.v1':
      return {
        title: 'Tu prueba termina pronto',
        detail: `La prueba${plan ? ` del plan ${plan}` : ''}${gym ? ` de ${gym}` : ''} termina el ${isoDate(p.trial_ends_on) ?? 'próximo día'}. Elegí cómo seguir.`,
        href: panel('/plan-gymbros'),
        cta: 'Ver planes',
        kind: 'money',
      };
    case 'trial_ended.v1':
      return {
        title: 'Terminó tu prueba',
        detail: `${gym ?? 'Tu gimnasio'} siguió en el plan gratis. Podés pasarte a otro cuando quieras.`,
        href: panel('/plan-gymbros'),
        cta: 'Ver planes',
        kind: 'money',
      };
    case 'plan_over_limit.v1':
      return {
        title: 'Te pasaste del límite de socios',
        detail: `${gym ?? 'Tu gimnasio'} tiene ${p.active_members ?? 'más'} socios activos y ${plan ? `el plan ${plan}` : 'tu plan'} permite ${p.max_active_members ?? 'menos'}.${text(p.read_only_on) ? ` Desde el ${text(p.read_only_on)} queda en solo lectura.` : ''}`,
        href: panel('/plan-gymbros'),
        cta: 'Ver planes',
        kind: 'alert',
      };
    case 'courtesy_granted.v1':
      return {
        title: 'Tenés una cortesía de GymBrOS',
        detail: `${gym ?? 'Tu gimnasio'} usa ${plan ? `el plan ${plan}` : 'un plan más completo'} sin cargo${isoDate(p.courtesy_until) ? ` hasta el ${isoDate(p.courtesy_until)}` : ''}.`,
        href: panel('/plan-gymbros'),
        cta: 'Ver tu plan',
        kind: 'gift',
      };
    case 'courtesy_ending.v1':
      return {
        title: 'Tu cortesía termina pronto',
        detail: `${isoDate(p.courtesy_until) ? `El ${isoDate(p.courtesy_until)}` : 'Pronto'} ${gym ?? 'tu gimnasio'} vuelve a ${text(p.base_plan_name) ? `el plan ${text(p.base_plan_name)}` : 'su plan'}.`,
        href: panel('/plan-gymbros'),
        cta: 'Ver tu plan',
        kind: 'gift',
      };
    case 'cash_alert.v1':
      return {
        title: 'Hay un patrón para revisar',
        detail: `Encontramos algo raro en los cobros${gym ? ` de ${gym}` : ''}. Revisalo cuando puedas.`,
        href: panel('/alertas'),
        cta: 'Ver alertas',
        kind: 'alert',
      };
    case 'passkey_added.v1':
      return {
        title: 'Se agregó una llave de acceso a tu cuenta',
        detail: 'Si no fuiste vos, quitala y cambiá tu contraseña.',
        href: '/perfil',
        cta: 'Ver mis llaves de acceso',
        kind: 'alert',
      };
    case 'member_transfer.v1':
      return {
        title: `${text(p.from_gym_name) ?? 'Tu gimnasio'} quiere pasarte a ${text(p.to_gym_name) ?? 'otro gimnasio de la cadena'}`,
        detail: 'Aceptalo o rechazalo desde el inicio. Tus cuotas y tu plan quedan en el gimnasio de antes.',
        href: '/inicio',
        cta: 'Ver el pedido',
        kind: 'people',
      };
    case 'chain_gym_invite.v1':
      return {
        title: `Te invitaron a la cadena ${text(p.chain_name) ?? 'de otro dueño'}`,
        detail: `Aceptala eligiendo qué compartís${gym ? ` de ${gym}` : ''}, o rechazala. Sin aceptar, la cadena no ve nada.`,
        href: panel('/cadena'),
        cta: 'Ver la invitación',
        kind: 'people',
      };
    case 'auto_inactive.v1':
      return { title: 'Te esperamos en el gimnasio', detail: text(p.text), href: null, cta: null, kind: 'people' };
    case 'auto_welcome.v1':
      return { title: 'Te damos la bienvenida', detail: text(p.text), href: null, cta: null, kind: 'people' };
    default:
      return { title: 'Aviso', detail: gym, href: null, cta: null, kind: 'info' };
  }
}
