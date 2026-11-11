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
  return to(error ? '/login?error=1' : '/gimnasios');
}
