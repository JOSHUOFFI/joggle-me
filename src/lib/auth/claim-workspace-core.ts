import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function claimWorkspaceWithGuestToken(
  supabase: SupabaseClient,
  token: string,
): Promise<boolean> {
  if (!TOKEN_PATTERN.test(token)) return false;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { error } = await supabase.rpc("claim_guest_workspace", {
    p_token_hash: tokenHash,
  });
  return !error;
}
