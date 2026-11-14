import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { homeFor, safeNextPath } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/server/workspaces';

// Borde de confianza: el link lo puede armar cualquiera. Lista cerrada con los tipos de nuestras plantillas
// (`email` es el genérico de Supabase para confirmar). El token solo se acota en forma y largo: lo valida verifyOtp,
// y atarlo al formato exacto de una versión de Auth rompería todos los links si el Auth alojado lo cambia.
const querySchema = z.object({
  type: z.enum(['signup', 'recovery', 'email']),
  token_hash: z.string().regex(/^[\w-]{20,200}$/),
});

// Llega desde los emails de Supabase: {{ .RedirectTo }}&token_hash=…&type=…
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const hasNext = params.has('next');
  const next = safeNextPath(params.get('next'), '/onboarding');

  const parsed = querySchema.safeParse({ type: params.get('type'), token_hash: params.get('token_hash') });
  if (!parsed.success) return NextResponse.redirect(new URL('/login?error=link', request.url));

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp(parsed.data);
  if (error) return NextResponse.redirect(new URL('/login?error=link', request.url));

  // Auth no pisa la contraseña de una cuenta sin confirmar: si el mail se pidió de nuevo, la que quedó guardada es la
  // del primero que se registró con este email, que puede ser otra persona. Se anula y la elige quien abrió el link.
  // 5 s: en el alta original las dos fechas salen del mismo pedido a Auth (milisegundos); de más, solo se vuelve a elegir.
  const { type } = parsed.data;
  const reRegistered =
    type !== 'recovery' &&
    Date.parse(data.user?.confirmation_sent_at ?? '') - Date.parse(data.user?.created_at ?? '') > 5_000;
  if (reRegistered) await supabase.auth.updateUser({ password: randomBytes(32).toString('base64url') });

  // Una recuperación termina siempre en el formulario de contraseña, diga lo que diga `next`.
  if ((reRegistered || type === 'recovery') && !next.startsWith('/auth/reset')) {
    const reset = hasNext ? `/auth/reset?next=${encodeURIComponent(next)}` : '/auth/reset';
    return NextResponse.redirect(new URL(reset, request.url));
  }

  return NextResponse.redirect(new URL(hasNext ? next : homeFor(await getWorkspaces()), request.url));
}
