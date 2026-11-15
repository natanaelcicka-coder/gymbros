// Plantillas de avisos. Versionadas: si cambia el sentido de un aviso, se crea
// "<nombre>.v2" y se deja la v1 para los envíos ya encolados.
// Reglas: sin datos de salud, sin teléfonos, sin montos de deuda en el asunto.
// Todo el texto en español rioplatense (voseo).

import { BADGE_NAME, badgeLevelLabel, isBadge } from '../badges';
import { formatDate, formatMoney } from '../format';

type Payload = Record<string, unknown>;
export type EmailMessage = { subject: string; text: string; html: string };

const APP_URL = () => process.env.NEXT_PUBLIC_APP_URL ?? '';

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

// El payload viene de la cola sin tipos: un dato que falta se muestra vacío (fecha) o en $ 0 (monto), sin romper el envío.
const fmtDate = (iso: unknown) => formatDate(String(iso ?? ''));
const fmtMoney = (n: unknown) => formatMoney(String(n ?? 0));

function layout(title: string, lines: string[], cta?: { label: string; path: string }): EmailMessage['html'] {
  // Mismo diseño que las plantillas de Auth (supabase/templates): tablas y estilos en línea para que Gmail y Outlook lo respeten.
  const font = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr><td style="border-radius:999px;background:#c8f032"><a href="${esc(APP_URL() + cta.path)}" style="display:inline-block;padding:15px 28px;font-size:16px;font-weight:800;color:#0b0b0b;text-decoration:none;border-radius:999px">${esc(cta.label)}</a></td></tr></table>`
    : '';
  // Modo oscuro: Apple Mail usa el bloque @media (mismos tonos que el panel); la app de Gmail invierte los colores
  // por su cuenta, por eso la franja negra va también como degradé (no lo invierte) y el logo trae su fondo.
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){.bg{background:#0b0b0b!important}.card{background:#161616!important;color:#f4f4f1!important}.txt{color:#d4d4cf!important}.muted{color:#a3a39c!important}.line{border-color:#2a2a2a!important}.head{background:#161616!important;background-image:none!important}}</style></head>
<body class="bg" style="margin:0;padding:0;background:#f2f2ee">
<table class="bg" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2ee"><tr><td align="center" style="padding:32px 16px">
<table class="card" role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:20px;overflow:hidden;font-family:${font};color:#0b0b0b">
<tr><td class="head" style="background:#0b0b0b;background-image:linear-gradient(#0b0b0b,#0b0b0b);padding:16px 20px"><img src="${esc(APP_URL())}/brand/email-logo-2.png" width="184" height="55" alt="GymBrOS" style="display:block;border:0;color:#c8f032;font-size:22px;font-weight:900"></td></tr>
<tr><td style="padding:36px 32px 32px">
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.15;font-weight:900;text-transform:uppercase;letter-spacing:-0.3px">${esc(title)}</h1>
${lines.map((l) => `<p class="txt" style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#3a3a3a">${esc(l)}</p>`).join('')}${button}
<p class="muted line" style="margin:28px 0 0;padding-top:20px;border-top:1px solid #e6e6e0;font-size:12px;line-height:1.55;color:#8a8a8a">Recibís este aviso porque sos socio o staff de un gimnasio que usa GymBrOS. Podés elegir qué avisos recibir desde tu perfil.</p>
</td></tr></table>
<p class="muted" style="margin:20px 0 0;font-family:${font};font-size:12px;color:#8a8a8a">GymBrOS · Gestión para gimnasios</p>
</td></tr></table>
</body></html>`;
}

const templates: Record<string, (p: Payload) => EmailMessage> = {
  'invoice_due_soon.v1': (p) => {
    const lines = [
      `Tu cuota de ${p.gym_name} vence el ${fmtDate(p.due_date)}.`,
      'Entrá a la app para ver el detalle y cómo pagar.',
    ];
    return {
      subject: `Tu cuota de ${p.gym_name} vence pronto`,
      text: lines.join('\n'),
      html: layout('Tu cuota vence pronto', lines, {
        label: 'Ver mi cuota',
        path: '/cuotas',
      }),
    };
  },
  'invoice_overdue.v1': (p) => {
    const lines = [
      `Tu cuota de ${p.gym_name} venció el ${fmtDate(p.due_date)}.`,
      'Si ya pagaste, avisale a la recepción para que lo registre.',
    ];
    return {
      subject: `Tenés una cuota vencida en ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout('Cuota vencida', lines, {
        label: 'Ver mi cuota',
        path: '/cuotas',
      }),
    };
  },
  'price_increase.v1': (p) => {
    const lines = [
      `${p.gym_name} actualiza el precio del plan ${p.plan_name}.`,
      `Desde el ${fmtDate(p.valid_from)} el nuevo valor es ${fmtMoney(p.amount)}.`,
    ];
    return {
      subject: `Cambio de precio en ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout('Cambio de precio', lines),
    };
  },
  'owner_weekly_summary.v1': (p) => {
    const lines = [
      `Cobrado en los últimos 7 días: ${fmtMoney(p.collected_7d)}.`,
      `Socios nuevos: ${p.new_members_7d}. Socios con cuotas vencidas: ${p.members_overdue}.`,
      `Ingresos registrados (check-ins): ${p.checkins_7d}.`,
    ];
    return {
      subject: `Resumen semanal de ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout(`Resumen semanal de ${p.gym_name}`, lines, {
        label: 'Abrir el panel',
        path: '/panel',
      }),
    };
  },
  // Informe al dueño (solo email). El cuerpo lleva montos (decisión del dueño); el asunto, nunca.
  // Sin nombres de socios ni datos de salud: el payload trae solo cifras del gimnasio.
  'owner_report.v1': (p) => {
    const f = (p.figures ?? {}) as { current?: Payload; change?: Payload };
    const cur = f.current ?? {};
    const ch = f.change ?? {};
    const monthly = p.frequency === 'monthly';
    const reports = typeof p.slug === 'string' && p.slug ? `/panel/${p.slug}/reportes` : '/panel';
    const rate = typeof cur.overdue_rate === 'string' ? `${cur.overdue_rate.replace('.', ',')} %` : null;
    // Proyección (solo el semanal de un Max): los montos vienen de Postgres como string; acá solo se formatean.
    const proj = (p.projection ?? {}) as Payload;
    const lines = [
      `Del ${fmtDate(p.period_start)} al ${fmtDate(p.period_end)}.`,
      `Cobrado: ${fmtMoney(cur.collected)} (${change(ch.collected)} contra el período anterior).`,
      `Pendiente hoy: ${fmtMoney(cur.pending_total)} (${change(ch.pending_total)}) · Vencido hoy: ${fmtMoney(cur.overdue_total)} (${change(ch.overdue_total)}).`,
      rate ? `Morosidad: ${rate} de los socios activos.` : 'Morosidad: sin socios activos.',
      `Altas: ${cur.new_members ?? 0} (${change(ch.new_members)}) · Bajas: ${cur.ended_memberships ?? 0} (${change(ch.ended_memberships)}) · Asistencias: ${cur.checkins ?? 0} (${change(ch.checkins)}).`,
      `Socios activos: ${cur.active_members ?? 0} (${change(ch.active_members)}).`,
      ...(typeof proj.min === 'string' && typeof proj.max === 'string'
        ? [`Estimación de este mes: entre ${fmtMoney(proj.min)} y ${fmtMoney(proj.max)} (no es una promesa).`]
        : []),
      `Para dejar de recibirlo, entrá a ${APP_URL()}${reports === '/panel' ? reports : `${reports}/informe`}.`,
    ];
    return {
      subject: `Tu informe ${monthly ? 'mensual' : 'semanal'} de ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout(monthly ? 'Tu informe mensual' : 'Tu informe semanal', lines, {
        label: 'Ver en el panel',
        path: reports,
      }),
    };
  },
  // Alertas de caja: sale solo en la app y el celular (el push dice "Tenés un aviso nuevo"); la plantilla existe
  // por si algún día va por email. Sin nombres del staff ni de socios: eso se ve en el panel.
  'cash_alert.v1': (p) => {
    const path = typeof p.slug === 'string' && p.slug ? `/panel/${p.slug}/alertas` : '/panel';
    const lines = [`Hay un patrón para revisar en la caja de ${p.gym_name}.`];
    return {
      subject: 'Hay un patrón para revisar',
      text: lines.join('\n'),
      html: layout('Hay un patrón para revisar', lines, { label: 'Ver alertas', path }),
    };
  },
  // Insignia nueva del socio. Sin datos de salud ni plata: solo el nombre y el nivel.
  'badge_earned.v1': (p) => {
    const level = Number(p.level);
    const what = isBadge(p.badge)
      ? `${BADGE_NAME[p.badge]}: ${Number.isInteger(level) && level > 0 ? badgeLevelLabel(p.badge, level) : 'nivel nuevo'}`
      : 'una insignia nueva';
    const lines = [
      `${p.gym_name ? `En ${p.gym_name} ganaste` : 'Ganaste'} la insignia ${what}.`,
      '¡Seguí así! Mirá todas tus insignias y cuánto te falta para la próxima.',
    ];
    return {
      subject: '¡Ganaste una insignia nueva!',
      text: lines.join('\n'),
      html: layout('¡Insignia nueva!', lines, { label: 'Ver mis insignias', path: '/inicio#insignias' }),
    };
  },
  // Avisos automáticos (P6): el cuerpo es el texto del dueño, ya con {nombre} y {dias} reemplazados en la base
  // (sin links, emails ni $). layout() lo escapa. Sin montos ni salud; el push sigue con el texto fijo.
  'auto_inactive.v1': (p) => autoNotice(`Te esperamos en ${p.gym_name}`, 'Te esperamos en el gimnasio', p),
  'auto_welcome.v1': (p) => autoNotice(`Bienvenida a ${p.gym_name}`, 'Te damos la bienvenida', p),
  'gym_status_changed.v1': (p) => {
    const status = p.status === 'suspended' ? 'suspendido' : p.status === 'active' ? 'activo' : 'cerrado';
    const lines = [`El estado de tu gimnasio en GymBrOS cambió a: ${status}.`, 'Si tenés dudas, respondé este email.'];
    return {
      subject: 'Cambió el estado de tu gimnasio en GymBrOS',
      text: lines.join('\n'),
      html: layout('Estado del gimnasio', lines),
    };
  },
  'gym_join_request.v1': (p) => {
    const lines = [
      `${p.member_name} pidió sumarse a ${p.gym_name} desde la app.`,
      'Entrá al panel para aprobarlo o rechazarlo.',
    ];
    return {
      subject: 'Nuevo pedido de ingreso',
      text: lines.join('\n'),
      html: layout('Nuevo pedido de ingreso', lines, { label: 'Ver solicitudes', path: '/panel' }),
    };
  },
  'membership_cancelled.v1': (p) => {
    const lines = [
      `Registramos la baja de tu plan ${p.plan_name} en ${p.gym_name}.`,
      `Fecha efectiva: ${fmtDate(p.effective_date)}.`,
    ];
    return {
      subject: `Baja registrada en ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout('Baja registrada', lines),
    };
  },
  // Sin montos en el asunto. effective_from ya viene como dd/mm.
  'plan_changed.v1': (p) => {
    const lines = [
      `${p.gym_name} te pasó al plan ${p.plan_name}.`,
      `Rige desde tu próxima cuota, el ${p.effective_from}: ${fmtMoney(p.amount)} por período.`,
      'Las cuotas que ya tenías no cambian.',
    ];
    return {
      subject: `Cambió tu plan en ${p.gym_name}`,
      text: lines.join('\n'),
      html: layout('Cambió tu plan', lines, { label: 'Ver mis cuotas', path: '/cuotas' }),
    };
  },
  'support_access.v1': (p) => {
    const lines = [
      `El equipo de soporte de GymBrOS abrió un acceso temporal (${p.minutes} minutos) a datos de ${p.gym_name ?? 'tu cuenta'}.`,
      `Motivo: ${p.reason}.`,
      'Si no lo pediste, respondé este email.',
    ];
    return {
      subject: 'Acceso de soporte a tus datos en GymBrOS',
      text: lines.join('\n'),
      html: layout('Acceso de soporte', lines),
    };
  },
  // Aviso de seguridad: sin payload (ni el nombre de la llave ni el dispositivo).
  'passkey_added.v1': () => {
    const lines = [
      'Se agregó una llave de acceso para entrar a tu cuenta de GymBrOS.',
      'Si fuiste vos, no hagas nada.',
      'Si no fuiste vos, entrá a Perfil > Llaves de acceso, quitala y cambiá tu contraseña.',
    ];
    return {
      subject: 'Se agregó una llave de acceso a tu cuenta',
      text: lines.join('\n'),
      html: layout('Llave de acceso agregada', lines, { label: 'Ver mis llaves de acceso', path: '/perfil' }),
    };
  },
  'staff_invite.v1': (p) => {
    const lines = [`Te invitaron a sumarte al equipo de ${p.gym_name} en GymBrOS.`, 'El link vence en 7 días.'];
    return {
      subject: `Invitación al equipo de ${p.gym_name}`,
      text: `${lines.join('\n')}\n${APP_URL()}${p.path}`,
      html: layout('Invitación al equipo', lines, {
        label: 'Aceptar invitación',
        path: String(p.path),
      }),
    };
  },
  'member_invite.v1': (p) => {
    const lines = [
      `${p.gym_name} te invita a usar GymBrOS para ver tus cuotas y hacer el check-in.`,
      'El link vence en 7 días.',
    ];
    return {
      subject: `${p.gym_name} te invita a GymBrOS`,
      text: `${lines.join('\n')}\n${APP_URL()}${p.path}`,
      html: layout('Te invitaron a GymBrOS', lines, {
        label: 'Activar mi cuenta',
        path: String(p.path),
      }),
    };
  },
  // Cadenas: el socio con App acepta o rechaza el pase desde la App (hoy sale solo en la App y por push).
  'member_transfer.v1': (p) => {
    const lines = [
      `${p.from_gym_name} quiere pasarte a ${p.to_gym_name}, de la misma cadena.`,
      'Si aceptás, pasan tu nombre, tu teléfono, tu email y tu cuenta. Tus cuotas y tu plan quedan en el gimnasio de antes.',
    ];
    return {
      subject: `Te quieren pasar a ${p.to_gym_name}`,
      text: lines.join('\n'),
      html: layout('Pase a otro gimnasio', lines, { label: 'Ver el pedido', path: '/inicio' }),
    };
  },
  // Cadenas: invitación a un gimnasio, para sus dueños (hoy sale solo en la App y por push).
  'chain_gym_invite.v1': (p) => {
    const lines = [
      `Invitaron a ${p.gym_name} a la cadena ${p.chain_name}.`,
      'Entrá a Cadena, en el panel de tu gimnasio, para aceptarla eligiendo qué compartís, o rechazarla.',
    ];
    return {
      subject: `Te invitaron a la cadena ${p.chain_name}`,
      text: lines.join('\n'),
      html: layout('Invitación a una cadena', lines, { label: 'Ver la invitación', path: '/panel' }),
    };
  },
  // Plan GymBrOS (tarea diaria saas_lifecycle). Sin montos: el detalle está en el panel.
  'trial_ending.v1': (p) => {
    const lines = [
      `Tu prueba del plan ${p.plan_name ?? ''} en ${p.gym_name} termina el ${fmtDate(p.trial_ends_on)}.`,
      'Elegí tu plan para no pasar al plan Gratis.',
    ];
    return {
      subject: 'Tu prueba de GymBrOS termina en 3 días',
      text: lines.join('\n'),
      html: layout('Tu prueba termina pronto', lines, { label: 'Elegí tu plan', path: planPath(p) }),
    };
  },
  'trial_ended.v1': (p) => {
    const lines = [
      `Terminó la prueba de ${p.gym_name} y pasó al plan Gratis.`,
      'Podés elegir otro plan cuando quieras desde Plan GymBrOS.',
    ];
    return {
      subject: 'Terminó tu prueba de GymBrOS',
      text: lines.join('\n'),
      html: layout('Terminó tu prueba', lines, { label: 'Ver planes', path: planPath(p) }),
    };
  },
  'plan_over_limit.v1': (p) => {
    const lines = [
      `${p.gym_name} tiene ${p.active_members} socios activos y el plan ${p.plan_name} permite ${p.max_active_members}.`,
      `Elegí un plan antes del ${p.read_only_on} o el panel queda en solo lectura.`,
    ];
    return {
      subject: 'Te pasaste del límite de socios de tu plan',
      text: lines.join('\n'),
      html: layout('Te pasaste del límite de socios', lines, { label: 'Elegí tu plan', path: planPath(p) }),
    };
  },
  // Cortesía (la da el equipo de GymBrOS desde la Admin). Sin montos: es "sin cargo", no un precio.
  'courtesy_granted.v1': (p) => {
    const lines = [
      `${p.gym_name} tiene el plan ${p.plan_name} sin cargo hasta el ${fmtDate(p.courtesy_until)}.`,
      `Después sigue en su plan ${p.base_plan_name}. No tenés que hacer nada.`,
    ];
    return {
      subject: 'Tenés una cortesía de GymBrOS',
      text: lines.join('\n'),
      html: layout('Tenés una cortesía de GymBrOS', lines, { label: 'Ver mi plan', path: planPath(p) }),
    };
  },
  'courtesy_ending.v1': (p) => {
    const lines = [
      `La cortesía del plan ${p.plan_name} en ${p.gym_name} termina el ${fmtDate(p.courtesy_until)}. Después sigue en su plan ${p.base_plan_name}.`,
      // La tarea diaria manda estos dos datos solo si hoy tiene más socios que su plan propio.
      ...(p.active_members != null && p.max_active_members != null
        ? [
            `Hoy tiene ${p.active_members} socios activos y ese plan permite ${p.max_active_members}: elegí un plan más grande para no quedar en solo lectura.`,
          ]
        : []),
    ];
    return {
      subject: 'Tu cortesía de GymBrOS termina en 3 días',
      text: lines.join('\n'),
      html: layout('Tu cortesía termina pronto', lines, { label: 'Elegí tu plan', path: planPath(p) }),
    };
  },
};

/** Variación que ya calculó Postgres (texto, % entero): solo se le pone el signo. */
function change(v: unknown) {
  if (typeof v !== 'string' || v === '') return 'sin dato anterior';
  return v.startsWith('-') || v === '0' ? `${v} %` : `+${v} %`;
}

function autoNotice(subject: string, title: string, p: Payload): EmailMessage {
  const lines = [String(p.text ?? '')];
  return {
    subject,
    text: lines.join('\n'),
    html: layout(title, lines, { label: 'Abrir la app', path: '/inicio' }),
  };
}

function planPath(p: Payload) {
  return typeof p.slug === 'string' && p.slug ? `/panel/${p.slug}/plan-gymbros` : '/panel';
}

export function renderEmail(template: string, payload: unknown): EmailMessage {
  const fn = templates[template];
  if (!fn) throw new Error(`plantilla desconocida: ${template}`);
  return fn((payload ?? {}) as Payload);
}

export const TEMPLATE_NAMES = Object.keys(templates);
