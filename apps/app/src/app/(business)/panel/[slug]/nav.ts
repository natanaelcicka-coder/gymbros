import {
  Banknote,
  BellRing,
  ChartColumn,
  Dumbbell,
  House,
  Inbox,
  Layers,
  Lightbulb,
  Network,
  ScanLine,
  Settings,
  Siren,
  TrendingDown,
  TriangleAlert,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { canUse, type GymPlan } from '@/lib/gym-plan';

export type Role = 'owner' | 'reception' | 'trainer';

export type NavItem = {
  href: string;
  label: string;
  roles: Role[];
  icon: LucideIcon;
  /** El ítem se ve solo si el plan tiene la función (para no llenar el menú de Free); por la URL sale el cartel. */
  feature?: string;
  /** Roles que lo tienen como pestaña en la barra de abajo del celular; para el resto va en "Más". */
  tab?: Role[];
  /** Botón central lima de la barra. */
  center?: true;
  /** Título del grupo en la barra lateral del escritorio; sin grupo va en "Más herramientas". */
  group?: 'General' | 'Cobros' | 'Gimnasio';
};

// Una sola lista para la barra lateral, la barra de abajo y "Más". El orden es el de la barra lateral.
export const NAV: NavItem[] = [
  {
    href: '',
    label: 'Inicio',
    group: 'General',
    roles: ['owner', 'reception', 'trainer'],
    icon: House,
    tab: ['owner', 'reception', 'trainer'],
  },
  {
    href: '/socios',
    label: 'Socios',
    group: 'General',
    roles: ['owner', 'reception', 'trainer'],
    icon: Users,
    tab: ['owner', 'reception', 'trainer'],
  },
  {
    href: '/solicitudes',
    label: 'Solicitudes',
    group: 'General',
    roles: ['owner', 'reception'],
    icon: Inbox,
    tab: ['reception'],
  },
  { href: '/sumar-socios', label: 'Sumar socios', group: 'General', roles: ['owner', 'reception'], icon: UserPlus },
  {
    href: '/ejercicios',
    label: 'Ejercicios',
    group: 'General',
    roles: ['owner', 'reception', 'trainer'],
    icon: Dumbbell,
  },
  {
    href: '/cobros/registrar',
    label: 'Cobrar',
    group: 'Cobros',
    roles: ['owner', 'reception'],
    icon: Banknote,
    tab: ['owner', 'reception'],
    center: true,
  },
  // Decisión del dueño (13/11): Morosos es su pestaña; Reportes queda en "Más".
  {
    href: '/morosos',
    label: 'Morosos',
    group: 'Cobros',
    roles: ['owner', 'reception'],
    icon: TriangleAlert,
    tab: ['owner'],
  },
  { href: '/en-riesgo', label: 'En riesgo', group: 'Cobros', roles: ['owner', 'reception'], icon: TrendingDown },
  { href: '/planes', label: 'Planes', group: 'Cobros', roles: ['owner'], icon: Layers },
  { href: '/plan-gymbros', label: 'Plan GymBrOS', group: 'Gimnasio', roles: ['owner'], icon: Wallet },
  { href: '/reportes', label: 'Reportes', group: 'Gimnasio', roles: ['owner'], icon: ChartColumn },
  // Sin feature: un gimnasio Estándar o Plus también entra a una cadena por invitación (crearla pide Max).
  { href: '/cadena', label: 'Cadena', group: 'Gimnasio', roles: ['owner'], icon: Network },
  { href: '/checkin', label: 'Check-in', group: 'Gimnasio', roles: ['owner', 'reception'], icon: ScanLine },
  { href: '/equipo', label: 'Equipo', group: 'Gimnasio', roles: ['owner'], icon: UserCog },
  { href: '/configuracion', label: 'Configuración', group: 'Gimnasio', roles: ['owner'], icon: Settings },
  { href: '/alertas', label: 'Alertas', roles: ['owner'], icon: Siren, feature: 'cash_alerts' },
  {
    href: '/avisos-automaticos',
    label: 'Avisos automáticos',
    roles: ['owner'],
    icon: BellRing,
    feature: 'auto_rules',
  },
  { href: '/que-construimos', label: 'Qué construimos', roles: ['owner'], icon: Lightbulb, feature: 'roadmap_votes' },
];

/** Los ítems que ve este rol con este plan. Esconderlos no reemplaza el chequeo de cada página ni de la RPC. */
export function navFor(role: string, plan: GymPlan | null): NavItem[] {
  return NAV.filter((item) => item.roles.includes(role as Role) && (!item.feature || canUse(plan, item.feature)));
}

// Clases de cada link de la barra lateral; acá y no en panel-nav.tsx porque el layout (servidor) también las usa.
export const SIDE_ITEM =
  'flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const ROLE_LABEL: Record<string, string> = { owner: 'Dueño', reception: 'Recepción', trainer: 'Entrenador' };
