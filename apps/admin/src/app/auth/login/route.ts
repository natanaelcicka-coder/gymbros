import { NextResponse, type NextRequest } from 'next/server';
import { signInSchema } from '@gymbros/core';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const parsed = signInSchema.safeParse({ email: form.get('email'), password: form.get('password') });
  // 303: el navegador sigue con GET. Con 307 volvería a mandar el email y la contraseña a la página siguiente.
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url), { status: 303 });
  if (!parsed.success) return to('/login?error=1');

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (!error) return to('/gimnasios');
  // Demasiados intentos (429), sin red (0 o sin estado) o Auth caído (5xx) no son una contraseña mal escrita.
  const status = error.status ?? 0;
  return to(status === 429 || status === 0 || status >= 500 ? '/login?error=servicio' : '/login?error=1');
}
