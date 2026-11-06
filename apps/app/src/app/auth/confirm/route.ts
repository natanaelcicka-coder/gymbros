import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { homeFor, safeNextPath } from "@gymbros/core";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaces } from "@/server/workspaces";

// Llega desde los emails de Supabase: {{ .SiteURL }}/auth/confirm?token_hash=…&type=…
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const hasNext = params.has("next");
  const next = safeNextPath(params.get("next"), "/onboarding");

  if (!tokenHash || !type)
    return NextResponse.redirect(new URL("/login?error=link", request.url));

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    type,
    token_hash: tokenHash,
  });
  if (error)
    return NextResponse.redirect(new URL("/login?error=link", request.url));

  return NextResponse.redirect(
    new URL(hasNext ? next : homeFor(await getWorkspaces()), request.url),
  );
}
