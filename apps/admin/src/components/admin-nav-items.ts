// Menú de la Admin, fuera del archivo 'use client': así lo leen el layout y "Más" (Server Components) y AdminNav.
import type { ComponentType } from 'react';
import { CubeIcon } from '@/app/(admin)/modelo-3d/cube-icon';
import {
  ActivityIcon,
  BuildingIcon,
  ClipboardIcon,
  GlobeIcon,
  HomeIcon,
  KeyIcon,
  LayersIcon,
  NetworkIcon,
  ReceiptIcon,
  ShieldIcon,
  TagIcon,
  ThumbsUpIcon,
  UserIcon,
  UserPlusIcon,
  UsersIcon,
  WrenchIcon,
} from './status-icons';

export type PlatformRole = 'superadmin' | 'finance' | 'support' | 'content_editor' | 'content_reviewer' | 'readonly';

export type AdminNavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Roles que lo ven como pestaña de la barra de abajo (celular). */
  tab?: PlatformRole[];
  /** Roles que lo ven en el celular (barra y "Más"). Sin esto, todos. En escritorio no filtra: cada página chequea igual. */
  roles?: PlatformRole[];
};

export const ALL: PlatformRole[] = [
  'superadmin',
  'finance',
  'support',
  'content_editor',
  'content_reviewer',
  'readonly',
];
const OPS: PlatformRole[] = ['superadmin', 'support'];

/** Nombre de cada rol de plataforma en la interfaz. */
export const ROLE_LABEL: Record<string, string> = {
  superadmin: 'Superadmin',
  finance: 'Finanzas',
  support: 'Soporte',
  content_editor: 'Contenido',
  content_reviewer: 'Revisión',
  readonly: 'Solo lectura',
};

export const GROUPS: { title: string; items: AdminNavItem[] }[] = [
  {
    title: 'Negocio',
    items: [
      { href: '/', label: 'Inicio', icon: HomeIcon, tab: ALL },
      { href: '/gimnasios', label: 'Gimnasios', icon: BuildingIcon, tab: ALL },
      // Sin roles de contenido: admin_list_chains no los deja pasar.
      {
        href: '/cadenas',
        label: 'Cadenas',
        icon: NetworkIcon,
        roles: ['superadmin', 'finance', 'support', 'readonly'],
      },
      {
        href: '/facturacion',
        label: 'Facturación',
        icon: ReceiptIcon,
        tab: ['finance', 'content_editor', 'content_reviewer', 'readonly'],
      },
      { href: '/planes', label: 'Planes', icon: LayersIcon },
      { href: '/promociones', label: 'Promociones', icon: TagIcon },
      { href: '/altas', label: 'Altas', icon: UserPlusIcon, tab: ALL },
      { href: '/votos', label: 'Votos', icon: ThumbsUpIcon },
      { href: '/landing', label: 'Landing', icon: GlobeIcon },
    ],
  },
  {
    title: 'Personas',
    items: [
      { href: '/usuarios', label: 'Usuarios', icon: UserIcon },
      { href: '/equipo', label: 'Equipo', icon: UsersIcon },
      { href: '/auditoria', label: 'Auditoría', icon: ClipboardIcon },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { href: '/estado', label: 'Estado', icon: ActivityIcon, tab: OPS, roles: OPS },
      { href: '/operacion', label: 'Operación', icon: WrenchIcon, roles: OPS },
      { href: '/configuracion', label: 'Configuración', icon: KeyIcon },
      // Vista previa de "Mi progreso" con datos de ejemplo: no lee nada, la ve todo el equipo.
      { href: '/modelo-3d', label: 'Modelo 3D', icon: CubeIcon },
      { href: '/emergencia', label: 'Emergencia', icon: ShieldIcon, roles: ['superadmin'] },
    ],
  },
];

export const isTab = (item: AdminNavItem, role: string) => item.tab?.includes(role as PlatformRole) ?? false;
export const canSee = (item: AdminNavItem, role: string) => !item.roles || item.roles.includes(role as PlatformRole);
