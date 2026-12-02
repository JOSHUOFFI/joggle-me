import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claimWorkspaceAction } from "@/lib/actions/auth";
import { getGuestWorkspace } from "@/lib/guest-workspace";
import { hasVerifiedEmail } from "@/lib/auth/session";

export default async function LearnerAccountPage() {
  const auth = await createSupabaseServerClient();
  const { data: { user } } = await auth.auth.getUser();
  if (!hasVerifiedEmail(user)) redirect("/auth/login");
  const { data: profile } = await auth.from("learner_profiles")
    .select("full_name,email,created_at")
    .eq("user_id", user.id)
    .maybeSingle();
  const workspace = await getGuestWorkspace();
  return (
    <AppShell learnerName={profile?.full_name ?? "Learner"} authenticated>
      <h1 className="mb-5 text-3xl font-black text-[#35216B]">Learner account</h1>
      <Card className="max-w-2xl space-y-4 p-6">
        <div><p className="text-xs font-bold uppercase tracking-wide text-[#77758A]">Full name</p><p className="mt-1">{profile?.full_name ?? "Learner"}</p></div>
        <div><p className="text-xs font-bold uppercase tracking-wide text-[#77758A]">Verified email</p><p className="mt-1">{profile?.email ?? user.email}</p></div>
        <div><p className="text-xs font-bold uppercase tracking-wide text-[#77758A]">Learning workspace</p><p className="mt-1">{workspace.user ? workspace.isGuest ? "A guest workspace is available to connect." : "Your existing learning workspace is connected." : "No workspace is connected to this account yet."}</p></div>
        {workspace.isGuest && <form action={claimWorkspaceAction}><button className="rounded-xl bg-[#35216B] px-4 py-3 text-sm font-semibold text-white">Claim current guest workspace</button></form>}
      </Card>
    </AppShell>
  );
}
