// Contenido editable de la landing pública. Lo que va *entre asteriscos* se ve en el naranja de apoyo.
// Lo publica la Admin como landing/content.json en Storage
// y la app lo lee y lo valida con este mismo esquema; si no hay o no valida, usa LANDING_DEFAULT.
import { z } from 'zod';

export const LANDING_ICONS = {
  wallet: 'Billetera',
  qr: 'QR',
  userx: 'Socio con deuda',
  trending: 'Tendencia',
  bell: 'Aviso',
  sheet: 'Planilla',
  heart: 'Salud',
  chart: 'Gráfico',
  lock: 'Candado',
  shield: 'Escudo',
  users: 'Personas',
  dumbbell: 'Mancuerna',
  calendar: 'Calendario',
  clock: 'Reloj',
  star: 'Estrella',
} as const;

export type LandingIcon = keyof typeof LANDING_ICONS;

const text = (max: number) =>
  z.string().trim().min(1, 'Hay un texto vacío.').max(max, `Un texto pasa los ${max} caracteres.`);
const icon = z.enum(Object.keys(LANDING_ICONS) as [LandingIcon, ...LandingIcon[]]);
// null = la foto de fábrica que viene con la app. Si no, una imagen subida a landing/img/.
const image = z
  .string()
  .regex(/^img\/[0-9a-f-]{36}\.(jpg|png|webp)$/)
  .nullable();
const card = z.object({ icon, title: text(60), text: text(240) });

// "Próximamente", sin fechas. Cuando una función sale, publishLanding la saca sola: su label entra en includes.
const PLUS_SOON = [
  'Clases con cupo',
  'Mapa de horas pico',
  'Referidos',
  'Rutinas del entrenador',
  'Co-dueños',
  'Permisos por persona',
];
const MAX_SOON = ['Nutrición para tus socios'];

export const landingSchema = z.object({
  meta: z.object({ title: text(90), description: text(200) }),
  hero: z.object({
    eyebrow: text(60),
    titleLead: text(60),
    titleAccent: text(60),
    lead: text(400),
    primaryCta: text(40),
    secondaryCta: text(40),
    image,
  }),
  strip: z.array(text(60)).min(1).max(5),
  features: z.object({ title: text(90), lead: text(300), items: z.array(card).min(1).max(12) }),
  dark: z.object({ titleLead: text(60), titleAccent: text(80), text: text(500), cta: text(40), image }),
  member: z.object({
    eyebrow: text(40),
    title: text(90),
    text: text(400),
    bullets: z.array(text(80)).max(6),
    image,
  }),
  steps: z.object({
    title: text(90),
    items: z
      .array(z.object({ title: text(60), text: text(240) }))
      .min(1)
      .max(6),
  }),
  pricing: z.object({
    title: text(90),
    lead: text(300),
    note: text(120),
    // Lo arma la Admin desde los planes SaaS al publicar: no se edita a mano. Con default: lo publicado
    // antes de estos campos sigue validando (si no, la landing volvería entera a la de fábrica).
    plans: z
      .array(
        z.object({
          name: text(40),
          price: text(40),
          members: text(60),
          code: z
            .string()
            .regex(/^[a-z_]*$/)
            .max(40)
            .default(''),
          // 30: un plan que pierde algo del anterior lista todo lo suyo (hoy son 18 como mucho; queda margen para las funciones que salgan de "Próximamente").
          includes: z.array(text(80)).max(30).default([]),
          comingSoon: z.array(text(80)).max(8).default([]),
        }),
      )
      .max(8),
    // Lo único de los planes que se edita a mano: "Próximamente", por código de plan y sin fechas.
    // Lo publicado antes de este campo arranca con las listas de fábrica, no vacío.
    comingSoon: z
      .record(z.string().regex(/^[a-z_]+$/), z.array(text(80)).max(8))
      .default({ plus: PLUS_SOON, max: MAX_SOON }),
  }),
  security: z.array(card).max(6),
  closing: z.object({
    titleLead: text(60),
    titleAccent: text(40),
    text: text(300),
    primaryCta: text(40),
    secondaryCta: text(40),
    image,
  }),
  footer: z.object({ tagline: text(160) }),
  // Botón flotante. Sin número no se muestra. default: lo publicado antes de este campo sigue valiendo.
  whatsapp: z
    .object({
      number: z
        .string()
        .trim()
        .regex(/^(\d{10,15})?$/, 'El WhatsApp va con código de país, solo números (por ejemplo 5491112345678).'),
      message: text(200),
    })
    .default({ number: '', message: 'Hola, quiero saber más de GymBrOS.' }),
});

export type LandingContent = z.infer<typeof landingSchema>;

// Lo que tienen todos los planes y ya existe (Free lo muestra como base).
export const BASE_INCLUDES = [
  'Carnet digital',
  'Cuotas y registro de cobros',
  'Check-in con QR',
  'Morosos',
  'Avisos de vencimiento',
];
export const LANDING_DEFAULT: LandingContent = {
  meta: {
    title: 'GymBrOS · Cuotas, check-in y avisos para tu gimnasio',
    description:
      'Registrá los pagos, mirá quién debe y dejá que tus socios entren con QR. Tu gimnasio sigue cobrando como siempre.',
  },
  hero: {
    eyebrow: 'Para gimnasios de Argentina',
    titleLead: 'Tu gimnasio,',
    titleAccent: 'en orden.',
    lead: 'Cuotas, check-in con QR y avisos en un solo lugar. Vos *cobrás como siempre*: GymBrOS te ayuda a saber quién pagó, quién debe y quién entró.',
    primaryCta: 'Crear mi gimnasio gratis',
    secondaryCta: 'Soy socio, busco mi gimnasio',
    image: null,
  },
  strip: ['Sin comisiones por cobro', 'Tus socios no instalan nada', 'Empezás gratis'],
  features: {
    title: 'Todo lo de la recepción, en *una pantalla*',
    lead: 'Dejá el cuaderno y las planillas. GymBrOS ordena socios, cuotas y asistencia para que vos te ocupes del gimnasio.',
    items: [
      {
        icon: 'wallet',
        title: 'Cobros registrados',
        text: 'Anotá el pago en segundos y la cuota del socio se actualiza sola. Vos seguís cobrando como siempre.',
      },
      {
        icon: 'qr',
        title: 'Check-in con QR',
        text: 'Una tablet en la recepción muestra un QR que cambia cada 30 segundos. El socio lo escanea y entra.',
      },
      {
        icon: 'userx',
        title: 'Morosos a la vista',
        text: 'La lista de quién debe y cuánto, lista para avisarle. Sin planillas ni cuadernos.',
      },
      { icon: 'trending', title: 'Socios en riesgo', text: 'Mirá quién dejó de venir antes de que se dé de baja.' },
      {
        icon: 'bell',
        title: 'Avisos automáticos',
        text: 'Vencimientos y aumentos llegan por email y notificación al celular del socio.',
      },
      {
        icon: 'sheet',
        title: 'Importá tus socios',
        text: 'Guardá tu planilla como CSV, subila y empezá con todo cargado. Desde el plan Estándar.',
      },
      {
        icon: 'heart',
        title: 'Apto físico',
        text: 'Guardá el apto de cada socio cifrado, con fecha de vencimiento. Desde el plan Estándar.',
      },
      {
        icon: 'chart',
        title: 'Reportes',
        text: 'Ingresos, altas y asistencia del mes. Exportalos desde el plan Estándar.',
      },
    ],
  },
  dark: {
    titleLead: 'Vos cobrás.',
    titleAccent: 'Nosotros llevamos la cuenta.',
    text: 'GymBrOS *no toca la plata* de tus socios: no hay pasarela ni comisión. Te pagan en efectivo o por transferencia, como siempre, y vos lo registrás. El pago se aplica a la cuota más vieja y el socio ve su estado al instante.',
    cta: 'Empezar ahora',
    image: null,
  },
  member: {
    eyebrow: 'Para el socio',
    title: 'Su carnet, siempre *en el bolsillo*',
    text: 'Cada socio tiene su carnet en el celular: ve su plan, cuándo vence y si está al día. Entra al sitio desde el navegador y lo agrega a la pantalla de inicio, sin bajar nada de ninguna tienda.',
    bullets: ['Su cuota y el próximo vencimiento', 'Check-in con la cámara del celular', 'Los avisos del gimnasio'],
    image: null,
  },
  steps: {
    title: 'Arrancás en *una tarde*',
    items: [
      { title: 'Creá tu gimnasio', text: 'Cargá tus planes y precios: mensual, trimestral, pase libre o lo que uses.' },
      {
        title: 'Sumá a tus socios',
        text: 'Importalos desde tu planilla o compartí el QR del gimnasio para que se sumen solos.',
      },
      { title: 'Abrí la puerta', text: 'Registrá los pagos y dejá la tablet con el QR en la recepción. Listo.' },
    ],
  },
  pricing: {
    title: 'Un plan para cada tamaño',
    lead: 'Todos los planes traen cuotas, check-in y avisos. Cambia cuántos socios activos tenés, y *varias sedes* van en Max.',
    note: 'Precios en pesos argentinos.',
    // Los del seed (05/11/2026): se reemplazan por los de la base la primera vez que se publica.
    plans: [
      {
        code: 'free',
        name: 'Free',
        price: '$ 0',
        members: 'Hasta 10 socios activos',
        includes: [
          'Carnet digital',
          'Cuotas y registro de cobros',
          'Check-in con QR',
          'Morosos',
          'Avisos de vencimiento',
          'Hasta 2 usuarios del equipo',
        ],
        comingSoon: [],
      },
      {
        code: 'estandar',
        name: 'Estándar',
        price: '$ 50.000',
        members: 'Hasta 100 socios activos',
        includes: [
          'Todo lo de Free',
          'Hasta 5 usuarios del equipo',
          '10 exportaciones CSV por día',
          'Importar socios desde una planilla',
          'Aumentos de precios programados',
          'Apto físico',
          'Carnet sin la marca GymBrOS',
        ],
        comingSoon: [],
      },
      {
        code: 'plus',
        name: 'Plus',
        price: '$ 100.000',
        members: 'Hasta 599 socios activos',
        includes: ['Todo lo de Estándar', 'Hasta 15 usuarios del equipo', '30 exportaciones CSV por día'],
        comingSoon: PLUS_SOON,
      },
      {
        code: 'max',
        name: 'Max',
        price: '$ 130.000',
        members: 'Socios sin límite',
        // Lo mismo que arma publishLanding con el catálogo de hoy (P2-P6 ya salieron, sin beta).
        includes: [
          'Todo lo de Plus',
          'Usuarios del equipo sin tope',
          'Exportaciones sin tope',
          'Sedes adicionales',
          'Acceso anticipado a las novedades',
          'Votar qué construimos después',
          'Informe periódico al dueño',
          'Alertas de caja',
          'Proyección de ingresos',
          'Avisos automáticos para motivar a tus socios',
        ],
        comingSoon: MAX_SOON,
      },
    ],
    comingSoon: { plus: PLUS_SOON, max: MAX_SOON },
  },
  security: [
    { icon: 'lock', title: 'Datos cifrados', text: 'Teléfonos, emails y aptos físicos se guardan cifrados.' },
    { icon: 'shield', title: 'Doble verificación', text: 'Todo el equipo del gimnasio entra con un código extra.' },
    {
      icon: 'users',
      title: 'Cada uno ve lo suyo',
      text: 'Ningún gimnasio ve los datos de otro, y cada socio ve solo los suyos.',
    },
  ],
  closing: {
    titleLead: 'Ordená tu gimnasio',
    titleAccent: 'hoy.',
    text: 'Creá tu cuenta gratis y cargá tus primeros socios en minutos.',
    primaryCta: 'Crear mi gimnasio',
    secondaryCta: 'Ya tengo cuenta',
    image: null,
  },
  footer: { tagline: 'Cuotas, check-in y avisos para gimnasios de Argentina.' },
  whatsapp: { number: '', message: 'Hola, quiero saber más de GymBrOS.' },
};

/** Enlace de WhatsApp con el mensaje ya escrito, o null si todavía no hay número. */
export const whatsappUrl = ({ number, message }: LandingContent['whatsapp']) =>
  number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : null;

/** Tipo real de una imagen subida, por sus primeros bytes (el nombre y el MIME los manda el navegador). */
export function sniffImage(bytes: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'jpg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'png';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}

type LandingPlanFeature = { code: string; label: string; enabled: boolean; beta?: boolean };
type LandingPlanInput = {
  code: string;
  name: string;
  monthly_price: string | number;
  max_active_members: number | null;
  max_staff: number | null;
  max_csv_exports_per_day: number | null;
  features: LandingPlanFeature[]; // en el orden del catálogo
};

const shown = (f: LandingPlanFeature) => f.enabled && !f.beta;

/**
 * Un plan SaaS como se muestra en la landing: precio, socios y lo incluido, armado desde los límites y las
 * funciones del plan. previous = el plan anterior (null en el primero). comingSoon lo pone publishLanding.
 * Dice "Todo lo de <anterior>" + lo que suma; si perdió algo del anterior, lista todo lo que tiene.
 */
export function landingPlan(plan: LandingPlanInput, previous: LandingPlanInput | null) {
  const price = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(
    Number(plan.monthly_price),
  );
  const members =
    plan.max_active_members === null
      ? 'Socios sin límite'
      : `Hasta ${plan.max_active_members.toLocaleString('es-AR')} socios activos`;
  const csv = plan.features.find((f) => f.code === 'csv_export');
  const mine = new Set(plan.features.filter(shown).map((f) => f.code));
  const inherited = previous?.features.filter(shown).map((f) => f.code) ?? [];
  // Si le falta algo del anterior, "Todo lo de X" sería mentira: se lista todo lo que sí tiene, y así se ve lo que se quitó.
  const keepsAll = previous !== null && inherited.every((code) => mine.has(code));
  const before = new Set(keepsAll ? inherited : []);
  const includes = [
    ...(keepsAll ? [`Todo lo de ${previous.name}`] : BASE_INCLUDES),
    plan.max_staff === null ? 'Usuarios del equipo sin tope' : `Hasta ${plan.max_staff} usuarios del equipo`,
    ...(csv && shown(csv)
      ? [
          plan.max_csv_exports_per_day === null
            ? 'Exportaciones sin tope'
            : `${plan.max_csv_exports_per_day} exportaciones CSV por día`,
        ]
      : []),
    // csv_export ya lo dice el renglón de las exportaciones.
    ...plan.features.filter((f) => shown(f) && !before.has(f.code) && f.code !== 'csv_export').map((f) => f.label),
  ];
  return { code: plan.code, name: plan.name, price, members, includes, comingSoon: [] as string[] };
}

type PricingPlan = LandingContent['pricing']['plans'][number];

/** ¿La landing publicada muestra los mismos planes, precios y límites que la base? */
export function pricingMatches(
  published: PricingPlan[],
  fresh: Pick<PricingPlan, 'code' | 'price' | 'members' | 'includes'>[],
): boolean {
  const key = (p: Pick<PricingPlan, 'code' | 'price' | 'members' | 'includes'>) =>
    JSON.stringify([p.code, p.price, p.members, p.includes]);
  return published.length === fresh.length && published.every((p, i) => key(p) === key(fresh[i]!));
}
