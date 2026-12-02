import { describe, expect, it, vi } from "vitest";
import { learnerEmailSchema, learnerNameSchema, learnerPasswordSchema } from "@/lib/auth/validation";
import { claimWorkspaceWithGuestToken } from "@/lib/auth/claim-workspace-core";
import { hasVerifiedEmail } from "@/lib/auth/session";

describe("learner registration validation", () => {
  it("requires a valid email, a learner name, and a strong password", () => {
    expect(learnerEmailSchema.safeParse("learner@example.com").success).toBe(true);
    expect(learnerEmailSchema.safeParse("not-an-email").success).toBe(false);
    expect(learnerNameSchema.safeParse(" Ada Learner ").data).toBe("Ada Learner");
    expect(learnerNameSchema.safeParse(" ").success).toBe(false);
    expect(learnerPasswordSchema.safeParse("short").success).toBe(false);
    expect(learnerPasswordSchema.safeParse("correct horse battery").success).toBe(true);
  });
});

describe("verified learner session", () => {
  it("requires the server-validated user to have a confirmed email", () => {
    expect(hasVerifiedEmail(null)).toBe(false);
    expect(hasVerifiedEmail({ email_confirmed_at: null })).toBe(false);
    expect(hasVerifiedEmail({ email_confirmed_at: "2026-12-01T00:00:00Z" })).toBe(true);
  });
});

describe("guest workspace claim request", () => {
  it("sends only the server-hashed guest capability and no browser identity or workspace id", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const supabase = { rpc } as never;
    const claimed = await claimWorkspaceWithGuestToken(supabase, "A".repeat(43));
    expect(claimed).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe("claim_guest_workspace");
    expect(rpc.mock.calls[0][1]).toEqual({ p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/) });
  });

  it("rejects malformed capabilities without calling the database", async () => {
    const rpc = vi.fn();
    const claimed = await claimWorkspaceWithGuestToken({ rpc } as never, "wrong");
    expect(claimed).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });
});
