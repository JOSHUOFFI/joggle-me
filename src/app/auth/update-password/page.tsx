import Link from "next/link";
import { AuthCard, AuthField, AuthLinks } from "@/components/auth/auth-card";
import { AuthSubmit } from "@/components/auth/auth-submit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { updatePasswordAction } from "@/lib/actions/auth";

export default async function UpdatePasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return <AuthCard title="Password reset expired" description="Request a new reset email to continue." error={error}>
    <AuthLinks><p><Link href="/auth/forgot-password" className="font-semibold">Request another reset link</Link></p></AuthLinks>
  </AuthCard>;
  return <AuthCard title="Choose a new password" description="Use at least 12 characters for your new password." error={error}>
    <form action={updatePasswordAction} className="space-y-4">
      <AuthField label="New password" name="password" type="password" autoComplete="new-password" minLength={12} />
      <AuthSubmit>Update password</AuthSubmit>
    </form>
  </AuthCard>;
}
