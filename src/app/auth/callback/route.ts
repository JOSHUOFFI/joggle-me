import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claimCurrentGuestWorkspace } from "@/lib/auth/workspace-claim";
import { hasVerifiedEmail } from "@/lib/auth/session";

function safePath(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\")
    ? value
    : "/dashboard";
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = safePath(request.nextUrl.searchParams.get("next"));
  if (!code) return NextResponse.redirect(new URL("/auth/login?error=callback", request.url));

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/auth/login?error=callback", request.url));

  const { data: { user } } = await supabase.auth.getUser();
  if (hasVerifiedEmail(user)) await claimCurrentGuestWorkspace(supabase);
  return NextResponse.redirect(new URL(next, request.url));
}
