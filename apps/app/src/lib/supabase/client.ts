// Cliente de Supabase para Client Components (navegador).
// Solo para cosas que necesitan el navegador (p. ej. escuchar cambios de sesión).
// Las escrituras van por Server Actions → RPC, no desde acá.
'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@gymbros/db';

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookieOptions: { secure: process.env.NODE_ENV === 'production' } },
  );
}
