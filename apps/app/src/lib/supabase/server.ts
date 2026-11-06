// Cliente de Supabase para Server Components, Server Actions y Route Handlers.
// Usa la SESIÓN DEL USUARIO (publishable key + cookies) → RLS siempre aplicada.
import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@gymbros/db';

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      // HttpOnly queda en false porque el cliente del navegador (MFA y push) lee
      // la sesión de la cookie; la CSP con nonce es la que cubre el XSS.
      cookieOptions: { secure: process.env.NODE_ENV === 'production' },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Llamado desde un Server Component: no puede escribir cookies.
            // No pasa nada: el proxy refresca la sesión en cada request.
          }
        },
      },
    },
  );
}

/**
 * Claims VERIFICADOS de la sesión (firma del JWT validada). Usar SIEMPRE esto
 * para decidir permisos en el servidor. Nunca getSession() para autorizar.
 */
export async function getClaims() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;
  return data.claims; // sub, email, aal, ...
}
