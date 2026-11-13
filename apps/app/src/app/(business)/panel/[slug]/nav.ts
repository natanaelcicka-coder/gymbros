import {
  Banknote,
  BellRing,
  ChartColumn,
  House,
  Inbox,
  Layers,
  Lightbulb,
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
};

// Una sola lista para la barra lateral, la barra de abajo y "Más". El orden es el de la barra lateral.
export const NAV: NavItem[] = [
  {
    href: '',
    label: 'Inicio',
    roles: ['owner', 'reception', 'trainer'],
    icon: House,
    tab: ['owner', 'reception', 'trainer'],
  },
  {
    href: '/socios',
    label: 'Socios',
    roles: ['owner', 'reception', 'trainer'],
    icon: Users,
    tab: ['owner', 'reception', 'trainer'],
  },
  { href: '/solicitudes', label: 'Solicitudes', roles: ['owner', 'reception'], icon: Inbox, tab: ['reception'] },
  { href: '/sumar-socios', label: 'Sumar socios', roles: ['owner', 'reception'], icon: UserPlus },
  {
    href: '/cobros/registrar',
    label: 'Cobrar',
    roles: ['owner', 'reception'],
    icon: Banknote,
    tab: ['owner', 'reception'],
    center: true,
  },
  // Decisión del dueño (13/11): Morosos es su pestaña; Reportes queda en "Más".
  { href: '/morosos', label: 'Morosos', roles: ['owner', 'reception'], icon: TriangleAlert, tab: ['owner'] },
  { href: '/en-riesgo', label: 'En riesgo', roles: ['owner', 'reception'], icon: TrendingDown },
  { href: '/planes', label: 'Planes', roles: ['owner'], icon: Layers },
  { href: '/plan-gymbros', label: 'Plan GymBrOS', roles: ['owner'], icon: Wallet },
  { href: '/reportes', label: 'Reportes', roles: ['owner'], icon: ChartColumn },
  { href: '/checkin', label: 'Check-in', roles: ['owner', 'reception'], icon: ScanLine },
  { href: '/equipo', label: 'Equipo', roles: ['owner'], icon: UserCog },
  { href: '/configuracion', label: 'Configuración', roles: ['owner'], icon: Settings },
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

export const ROLE_LABEL: Record<string, string> = { owner: 'Dueño', reception: 'Recepción', trainer: 'Entrenador' };
