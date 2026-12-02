import Link from "next/link";
import { AuthCard, AuthField, AuthLinks } from "@/components/auth/auth-card";
import { AuthSubmit } from "@/components/auth/auth-submit";
import { requestPasswordResetAction } from "@/lib/actions/auth";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string; sent?: string }> }) {
  const { error, sent } = await searchParams;
  return <AuthCard title="Reset your password" description="Enter your account email and we will send a secure password reset link." error={error} message={sent ? "If an account exists for that address, a reset link has been sent." : undefined}>
    <form action={requestPasswordResetAction} className="space-y-4">
      <AuthField label="Email" name="email" type="email" autoComplete="email" />
      <AuthSubmit>Send reset link</AuthSubmit>
    </form>
    <AuthLinks><p><Link href="/auth/login" className="font-semibold">Back to sign in</Link></p></AuthLinks>
  </AuthCard>;
}
