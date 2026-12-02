import "server-only";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { logger } from "@/lib/logger";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasVerifiedEmail } from "@/lib/auth/session";

export const GUEST_WORKSPACE_COOKIE = "joggle_workspace";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type GuestWorkspace = {
  id: string;
  guestTokenHash: string;
};

export type GuestWorkspaceContext = {
  supabase: ReturnType<typeof createAdminSupabaseClient>;
  user: GuestWorkspace;
  isGuest: boolean;
  guestError: null;
};

export type MissingGuestWorkspaceContext = {
  supabase: null;
  user: null;
  isGuest: false;
  guestError: unknown | null;
};

export async function getGuestWorkspace(): Promise<
  GuestWorkspaceContext | MissingGuestWorkspaceContext
> {
  try {
    const auth = await createSupabaseServerClient();
    const { data: { user: authUser } } = await auth.auth.getUser();
    if (hasVerifiedEmail(authUser)) {
      const admin = createAdminSupabaseClient();
      const { data: link } = await admin.from("learner_workspace_links")
        .select("workspace_id")
        .eq("user_id", authUser.id)
        .maybeSingle();
      if (link?.workspace_id) {
        const now = new Date();
        const { data: workspace } = await admin.from("guest_workspaces")
          .update({
            last_seen_at: now.toISOString(),
            expires_at: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq("id", link.workspace_id)
          .gt("expires_at", now.toISOString())
          .select("token_hash")
          .maybeSingle();
        if (workspace?.token_hash) {
          return {
            supabase: admin,
            user: { id: link.workspace_id, guestTokenHash: workspace.token_hash },
            isGuest: false,
            guestError: null,
          };
        }
      }
    }
  } catch {
    // Guest sessions do not require Auth and continue through their capability below.
  }

  const token = (await cookies()).get(GUEST_WORKSPACE_COOKIE)?.value;
  if (!token || !TOKEN_PATTERN.test(token)) {
    return { supabase: null, user: null, isGuest: false, guestError: null };
  }

  try {
    const supabase = createAdminSupabaseClient();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: workspaceId, error } = await supabase.rpc(
      "resolve_guest_workspace",
      { p_token_hash: tokenHash },
    );
    if (error || typeof workspaceId !== "string") {
      logger.error("Guest workspace lookup failed", { code: error?.code ?? null });
      return { supabase: null, user: null, isGuest: false, guestError: error };
    }
    return {
      supabase,
      user: { id: workspaceId, guestTokenHash: tokenHash },
      isGuest: true,
      guestError: null,
    };
  } catch (error) {
    logger.error("Guest workspace service is unavailable");
    return { supabase: null, user: null, isGuest: false, guestError: error };
  }
}

export async function requireGuestWorkspace() {
  const context = await getGuestWorkspace();
  if (!context.supabase || !context.user) {
    redirect("/workspace/start?next=%2Fdashboard");
  }
  return { supabase: context.supabase, user: context.user, isGuest: context.isGuest };
}
