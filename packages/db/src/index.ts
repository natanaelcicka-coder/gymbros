// Tipos generados desde la base. NO editar a mano:
//   pnpm db:types  (aplica las migraciones en PGlite, sin Docker; es lo mismo que verifica el CI)
export type { Database, Json } from './database.types';

import type { Database } from './database.types';

export type Tables<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Row'];
export type Functions<T extends keyof Database['public']['Functions']> = Database['public']['Functions'][T];
