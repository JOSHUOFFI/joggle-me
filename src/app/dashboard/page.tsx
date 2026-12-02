import { requireGuestWorkspace } from "@/lib/guest-workspace";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { GamificationDashboard } from "@/components/gamification-dashboard";
import {
  GamificationDataError,
  loadGamificationDashboard,
} from "@/lib/gamification/data";
import type { GamificationDashboardData } from "@/lib/gamification/data";
import { loadDashboardOverview } from "@/lib/dashboard/overview";
import {
  ContinueLearning,
  DashboardStats,
  DashboardWelcome,
  PerformancePreview,
  RecentActivity,
  RecentMaterialsPreview,
  RecentQuizzesPreview,
  RecommendationPanel,
} from "@/components/dashboard-overview";
import { DashboardCommunityPreview } from "@/components/dashboard-community-preview";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claimWorkspaceAction } from "@/lib/actions/auth";
import Link from "next/link";
import { hasVerifiedEmail } from "@/lib/auth/session";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ claim?: string }> }) {
  const { claim } = await searchParams;
  const workspaceContext = await requireGuestWorkspace();
  const { supabase, user } = workspaceContext;
  const auth = await createSupabaseServerClient();
  const { data: { user: authUser } } = await auth.auth.getUser();
  const { data: learnerProfile } = hasVerifiedEmail(authUser)
    ? await auth.from("learner_profiles").select("full_name,email").eq("user_id", authUser.id).maybeSingle()
    : { data: null };
  const { data: workspace } = await supabase
    .from("guest_workspaces")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle();
  const name = learnerProfile?.full_name ?? workspace?.display_name ?? "Learner";
  const [overview, gamification] = await Promise.all([
    loadDashboardOverview(supabase, user.id),
    loadGamificationDashboardSafely(supabase, user.id),
  ]);

  return (
    <AppShell learnerName={name} authenticated={hasVerifiedEmail(authUser)}>
      <div className="dashboard-home space-y-6">
        <DashboardWelcome name={name.split(" ")[0]} />
        {claim === "success" && <Card role="status" className="p-4 text-sm text-emerald-800">Your existing learning workspace is now connected to your learner account.</Card>}
        {claim === "failed" && <Card role="alert" className="p-4 text-sm text-red-700">The workspace could not be connected. Your guest workspace is still available; please retry.</Card>}
        {claim === "missing" && <Card role="status" className="p-4 text-sm text-[#6745C4]">There is no guest workspace capability in this browser to connect.</Card>}
        {hasVerifiedEmail(authUser) && <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div><p className="font-semibold text-[#35216B]">Learner account</p><p className="text-sm text-[#77758A]">{learnerProfile?.email ?? authUser.email}</p></div>
          <Link href="/account" className="text-sm font-semibold text-[#6745C4]">View profile</Link>
          {workspaceContext.isGuest && <form action={claimWorkspaceAction}><button className="rounded-xl border border-[#DDD8EF] px-3 py-2 text-sm font-semibold text-[#35216B]">Connect this workspace</button></form>}
        </Card>}
        {overview && (
          <>
            <DashboardStats data={overview} gamification={gamification?.data ?? null} />
            <div className="grid gap-4 xl:grid-cols-2">
              <ContinueLearning data={overview} />
              <RecommendationPanel data={overview} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <RecentMaterialsPreview data={overview} />
              <RecentQuizzesPreview data={overview} />
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
              <PerformancePreview data={overview} />
              <RecentActivity data={overview} />
            </div>
            <DashboardCommunityPreview
              supabase={supabase}
              userId={user.id}
              guestTokenHash={user.guestTokenHash}
            />
            {gamification && <GamificationSection data={gamification.data} loadError={gamification.error} />}
          </>
        )}
      </div>
    </AppShell>
  );
}

async function loadGamificationDashboardSafely(
  supabase: Awaited<ReturnType<typeof requireGuestWorkspace>>["supabase"],
  userId: string,
): Promise<{ data: GamificationDashboardData | null; error: GamificationDataError | null }> {
  try {
    return { data: await loadGamificationDashboard(supabase, userId), error: null };
  } catch (error) {
    if (!(error instanceof GamificationDataError)) throw error;
    return { data: null, error };
  }
}

function GamificationSection({ data, loadError }: {
  data: GamificationDashboardData | null;
  loadError: GamificationDataError | null;
}) {
  if (loadError) {
    return (
      <section id="gamification" aria-labelledby="gamification-heading" className="mt-6">
        <h2
          id="gamification-heading"
          className="mb-3 text-2xl font-black text-[#35216B]"
        >
          Achievements
        </h2>
        <Card className="p-5 text-sm text-amber-900" role="alert">
          {loadError.message}
        </Card>
      </section>
    );
  }
  if (!data) return null;
  return <GamificationDashboard data={data} />;
}

