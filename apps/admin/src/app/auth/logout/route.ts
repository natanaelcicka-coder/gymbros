import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  // local: borra la cookie antes de llamar a Auth (si Auth falla igual se cierra) y no corta los otros dispositivos.
  await supabase.auth.signOut({ scope: 'local' });
  // 303: el navegador sigue con GET a /login.
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}
