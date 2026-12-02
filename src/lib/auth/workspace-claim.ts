import "server-only";

import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GUEST_WORKSPACE_COOKIE } from "@/lib/guest-workspace";
import { claimWorkspaceWithGuestToken } from "@/lib/auth/claim-workspace-core";

export async function claimCurrentGuestWorkspace(
  supabase: SupabaseClient,
): Promise<"claimed" | "none" | "invalid"> {
  const cookieStore = await cookies();
  const token = cookieStore.get(GUEST_WORKSPACE_COOKIE)?.value;
  if (!token) return "none";
  if (!await claimWorkspaceWithGuestToken(supabase, token)) return "invalid";

  cookieStore.set(GUEST_WORKSPACE_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return "claimed";
}
