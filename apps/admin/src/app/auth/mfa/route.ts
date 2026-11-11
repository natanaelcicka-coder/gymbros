import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

// El proxy manda acá a quien entró con contraseña pero sin segundo factor (aal1).
export async function POST(request: NextRequest) {
  const back = (error: string) => NextResponse.redirect(new URL(`/mfa?error=${error}`, request.url), 303);
  const parsed = z
    .string()
    .regex(/^\d{6}$/)
    .safeParse(String((await request.formData()).get('code') ?? '').replace(/\s/g, ''));
  if (!parsed.success) return back('code');

  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp.find((f) => f.status === 'verified');
  if (!factor) return back('no-factor');

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  return error ? back('code') : NextResponse.redirect(new URL('/', request.url), 303);
}
