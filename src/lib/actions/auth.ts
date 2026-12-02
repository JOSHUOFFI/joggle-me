"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claimCurrentGuestWorkspace } from "@/lib/auth/workspace-claim";
import { learnerEmailSchema, learnerLoginPasswordSchema, learnerNameSchema, learnerPasswordSchema } from "@/lib/auth/validation";
import { hasVerifiedEmail } from "@/lib/auth/session";

function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

export async function registerLearnerAction(formData: FormData) {
  const email = learnerEmailSchema.safeParse(formData.get("email"));
  const password = learnerPasswordSchema.safeParse(formData.get("password"));
  const fullName = learnerNameSchema.safeParse(formData.get("fullName"));
  if (!email.success || !password.success || !fullName.success) {
    redirect("/auth/register?error=validation");
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email: email.data,
    password: password.data,
    options: {
      data: { full_name: fullName.data },
      emailRedirectTo: `${appUrl()}/auth/callback?next=%2Fdashboard`,
    },
  });
  if (error) redirect("/auth/register?error=signup");
  redirect("/auth/check-email");
}

export async function loginLearnerAction(formData: FormData) {
  const email = learnerEmailSchema.safeParse(formData.get("email"));
  const password = learnerLoginPasswordSchema.safeParse(formData.get("password"));
  if (!email.success || !password.success) redirect("/auth/login?error=validation");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.data,
    password: password.data,
  });
  if (error || !hasVerifiedEmail(data.user)) redirect("/auth/login?error=credentials");

  const claim = await claimCurrentGuestWorkspace(supabase);
  if (claim === "invalid") redirect("/auth/login?error=claim");
  redirect("/dashboard");
}

export async function logoutLearnerAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}

export async function requestPasswordResetAction(formData: FormData) {
  const email = learnerEmailSchema.safeParse(formData.get("email"));
  if (!email.success) redirect("/auth/forgot-password?error=validation");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${appUrl()}/auth/callback?next=%2Fauth%2Fupdate-password`,
  });
  if (error) redirect("/auth/forgot-password?error=request");
  redirect("/auth/forgot-password?sent=1");
}

export async function updatePasswordAction(formData: FormData) {
  const password = learnerPasswordSchema.safeParse(formData.get("password"));
  if (!password.success) redirect("/auth/update-password?error=validation");
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) redirect("/auth/login?error=session");
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) redirect("/auth/update-password?error=update");
  const claim = await claimCurrentGuestWorkspace(supabase);
  if (claim === "invalid") redirect("/auth/update-password?error=claim");
  redirect("/dashboard");
}

export async function claimWorkspaceAction() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !hasVerifiedEmail(user)) redirect("/auth/login?error=session");
  const result = await claimCurrentGuestWorkspace(supabase);
  if (result === "invalid") redirect("/dashboard?claim=failed");
  redirect(`/dashboard?claim=${result === "claimed" ? "success" : "missing"}`);
}
