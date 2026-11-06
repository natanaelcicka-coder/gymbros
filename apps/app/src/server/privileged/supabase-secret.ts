// ⚠️ CARPETA PRIVILEGIADA. La secret key SALTEA el RLS.
// Solo la usan: el worker de avisos (/api/internal/deliveries) y tareas de servidor.
// Regla ESLint: nada fuera de src/server/privileged/** ni de src/app/api/internal/** puede importar este archivo.
// Toda función que la use debe filtrar por gym_id / user_id a mano.
import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@gymbros/db';

export function createSecretClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('Falta SUPABASE_SECRET_KEY');
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
