import { NextResponse, type NextRequest } from "next/server";
import { homeFor, safeNextPath } from "@gymbros/core";
import { createClient } from "@/lib/supabase/server";
import { getWorkspaces } from "@/server/workspaces";

// Vuelta de Google (PKCE): /auth/callback?code=…&next=…
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const hasNext = params.has("next");
  const next = safeNextPath(params.get("next"), "/onboarding");

  if (!code)
    return NextResponse.redirect(new URL("/login?error=link", request.url));

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error)
    return NextResponse.redirect(new URL("/login?error=link", request.url));

  return NextResponse.redirect(
    new URL(hasNext ? next : homeFor(await getWorkspaces()), request.url),
  );
}
