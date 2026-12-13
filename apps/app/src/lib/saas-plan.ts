import { formatDate } from '@gymbros/core';
import { daysBetween } from './member-status';
import { SUPPORT_EMAIL } from './support';

/** Lo que devuelve la RPC my_gym_access (03 §5.11). Las fechas llegan como "AAAA-MM-DD". */
export type GymAccess = {
  status: string;
  subscription_status: string | null;
  plan_code: string | null;
  plan_name: string | null;
  period_end: string | null;
  active_members: number;
  max_active_members: number | null;
  trial_ends_on: string | null;
  over_limit_since: string | null;
  read_only_on: string | null;
  write_block: 'suspended' | 'over_limit' | null;
  discount_percent: number | null;
  discount_until: string | null;
  writable: boolean;
  // Cortesía: plan_code, plan_name y max_active_members son los del plan regalado; base_* son los del plan propio.
  courtesy_until: string | null; // null si no está vigente: lo resuelve la base, acá no se comparan fechas
  base_plan_name: string | null;
  base_max_active_members: number | null;
};

export type PlanBanner = {
  kind: 'suspended' | 'read_only' | 'over_limit' | 'trial' | 'courtesy';
  text: string;
  choosePlan: boolean;
};

const TRIAL_WARNING_DAYS = 7;

/**
 * El aviso de arriba del panel: suspendido, solo lectura, aviso por exceso, prueba por vencer o cortesía (en ese orden).
 * canExport: si el plan deja exportar (Free no); sin eso el aviso no promete "exportar".
 */
export function planBanner(
  access: GymAccess | null,
  today: string,
  isOwner: boolean,
  canExport: boolean,
): PlanBanner | null {
  if (!access) return null;
  const see = canExport ? 'Podés ver y exportar tus datos' : 'Podés ver tus datos';
  const plan = access.plan_name ?? '';
  const members = access.active_members;
  const max = access.max_active_members ?? 0;
  const tellOwner = ' Avisale al dueño del gimnasio.';

  if (access.write_block === 'suspended') {
    return {
      kind: 'suspended',
      text: `Tu gimnasio está suspendido en GymBrOS. ${see}, pero no cargar cambios. Escribinos a ${SUPPORT_EMAIL}.`,
      choosePlan: false,
    };
  }
  if (access.write_block === 'over_limit') {
    const base = `Tu panel está en solo lectura: tenés ${members} socios activos y el plan ${plan} permite ${max}. ${see}${canExport ? ',' : ''} y dar de baja socios.`;
    return isOwner
      ? {
          kind: 'read_only',
          text: `${base} Para seguir cargando, elegí un plan o dejá ${max} socios activos.`,
          choosePlan: true,
        }
      : { kind: 'read_only', text: base + tellOwner, choosePlan: false };
  }
  // Exceso en los 7 días de aviso. Si ya bajó al límite, la tarea diaria limpia over_limit_since.
  if (access.over_limit_since && access.read_only_on && access.max_active_members !== null && members > max) {
    const until = formatDate(access.read_only_on);
    const base = `Tenés ${members} socios activos y el plan ${plan} permite ${max}.`;
    return isOwner
      ? {
          kind: 'over_limit',
          text: `${base} Elegí un plan antes del ${until} o el panel queda en solo lectura.`,
          choosePlan: true,
        }
      : {
          kind: 'over_limit',
          text: `${base} Si no se resuelve antes del ${until}, el panel queda en solo lectura.${tellOwner}`,
          choosePlan: false,
        };
  }
  if (
    isOwner &&
    access.subscription_status === 'trialing' &&
    access.trial_ends_on &&
    daysBetween(today, access.trial_ends_on) <= TRIAL_WARNING_DAYS
  ) {
    return {
      kind: 'trial',
      text: `Tu prueba del plan ${plan} termina el ${formatDate(access.trial_ends_on)}. Elegí tu plan para no pasar al plan Gratis.`,
      choosePlan: true,
    };
  }
  if (isOwner && access.courtesy_until) {
    const until = formatDate(access.courtesy_until);
    const own = access.base_plan_name ?? '';
    const ownMax = access.base_max_active_members;
    const text =
      own === plan
        ? `Tu plan ${plan} es sin cargo hasta el ${until}, de cortesía.`
        : `Tenés el plan ${plan} de cortesía hasta el ${until}, sin cargo. Después seguís en tu plan ${own}.`;
    // Al terminar vuelve a su plan: si hoy no entra, se lo decimos antes de que quede en solo lectura.
    const over = ownMax !== null && members > ownMax;
    return {
      kind: 'courtesy',
      text: over
        ? `${text} Hoy tenés ${members} socios activos y tu plan ${own} permite ${ownMax}: elegí un plan más grande antes de esa fecha para no quedar en solo lectura.`
        : text,
      choosePlan: over,
    };
  }
  return null;
}

/** Frase para las pantallas que no dejan cargar: según por qué está bloqueado el panel. */
export function writeBlockLabel(block: GymAccess['write_block']): string {
  return block === 'over_limit' ? 'en solo lectura' : 'suspendido';
}

type Limits = { max_active_members: number | null; max_branches: number | null; max_staff: number | null };
type Usage = { members: number; branches: number; staff: number };

/**
 * Por qué un plan no le alcanza (la misma cuenta que choose_saas_plan), o null si le alcanza.
 * El equipo y las sedes de más quedan (13/12/2026): frenan solo en una bajada real (tope menor que el del plan
 * actual, `current`; null = sin tope o sin plan) y nunca al salir de la prueba. Gratis → Estándar con 7 de equipo, sí.
 */
export function planTooSmallReason(
  plan: Limits,
  usage: Usage,
  current: Limits | null,
  trialing = false,
): string | null {
  if (plan.max_active_members !== null && usage.members > plan.max_active_members) {
    return `Tenés ${usage.members} socios activos: este plan permite ${plan.max_active_members}.`;
  }
  if (trialing) return null;
  if (
    plan.max_branches !== null &&
    plan.max_branches < (current?.max_branches ?? Infinity) &&
    usage.branches > plan.max_branches
  ) {
    return `Tenés ${usage.branches} sedes activas: este plan permite ${plan.max_branches}.`;
  }
  if (plan.max_staff !== null && plan.max_staff < (current?.max_staff ?? Infinity) && usage.staff > plan.max_staff) {
    return `Tenés ${usage.staff} personas en el equipo: este plan permite ${plan.max_staff}.`;
  }
  return null;
}

/** true si el descuento sigue vigente: my_gym_access devuelve discount_until aunque ya haya pasado. */
export function discountActive(access: Pick<GymAccess, 'discount_percent' | 'discount_until'>, today: string) {
  return Boolean(access.discount_percent && access.discount_until && access.discount_until >= today);
}
