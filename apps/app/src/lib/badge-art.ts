import {
  BadgeCheck,
  CalendarCheck,
  CalendarHeart,
  Dumbbell,
  Flame,
  Moon,
  PartyPopper,
  RotateCcw,
  Sunrise,
  type LucideIcon,
} from 'lucide-react';
import type { BadgeKey } from '@gymbros/core';
import type { BadgeColors } from '@/components/medal';

// Ícono y colores de cada insignia, fijos en los dos temas: el emblema es un dibujo, no parte de la interfaz.
export const BADGE_ART: Record<BadgeKey, { Icon: LucideIcon; colors: BadgeColors }> = {
  visits: {
    Icon: Dumbbell,
    colors: { ring: '#2a3311', ray: '#c8f032', rayAlt: '#b3d92a', core: '#f4fbd9', ink: '#2a3311' },
  },
  tenure: {
    Icon: CalendarHeart,
    colors: { ring: '#5c1a0a', ray: '#ff5c34', rayAlt: '#f0491f', core: '#ffe6de', ink: '#5c1a0a' },
  },
  streak: {
    Icon: Flame,
    colors: { ring: '#5a3a00', ray: '#fbbf24', rayAlt: '#eaa910', core: '#fff3d1', ink: '#5a3a00' },
  },
  month: {
    Icon: CalendarCheck,
    colors: { ring: '#0c3442', ray: '#38bdf8', rayAlt: '#1fa8e6', core: '#e0f4fd', ink: '#0c3442' },
  },
  early: {
    Icon: Sunrise,
    colors: { ring: '#5b1238', ray: '#f9a8d4', rayAlt: '#f472b6', core: '#fde7f3', ink: '#5b1238' },
  },
  late: { Icon: Moon, colors: { ring: '#2e1065', ray: '#a78bfa', rayAlt: '#8b5cf6', core: '#ede9fe', ink: '#2e1065' } },
  weekend: {
    Icon: PartyPopper,
    colors: { ring: '#083d38', ray: '#2dd4bf', rayAlt: '#14b8a6', core: '#ddfaf5', ink: '#083d38' },
  },
  comeback: {
    Icon: RotateCcw,
    colors: { ring: '#4a0a52', ray: '#e879f9', rayAlt: '#d946ef', core: '#fbe8fe', ink: '#4a0a52' },
  },
  punctual: {
    Icon: BadgeCheck,
    colors: { ring: '#1f2937', ray: '#e2e8f0', rayAlt: '#cbd5e1', core: '#f8fafc', ink: '#1f2937' },
  },
};
