import Link from "next/link";
import { AuthCard, AuthField, AuthLinks } from "@/components/auth/auth-card";
import { AuthSubmit } from "@/components/auth/auth-submit";
import { loginLearnerAction } from "@/lib/actions/auth";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; verified?: string }> }) {
  const { error, verified } = await searchParams;
  return <AuthCard title="Sign in to JOGGLE ME" description="Continue with your verified learner account." error={error} message={verified ? "Your email is verified. You can now sign in." : undefined}>
    <form action={loginLearnerAction} className="space-y-4">
      <AuthField label="Email" name="email" type="email" autoComplete="email" />
      <AuthField label="Password" name="password" type="password" autoComplete="current-password" />
      <AuthSubmit>Sign in</AuthSubmit>
    </form>
    <AuthLinks>
      <p><Link href="/auth/forgot-password" className="font-semibold">Forgot your password?</Link></p>
      <p>New to JOGGLE ME? <Link href="/auth/register" className="font-semibold">Create an account</Link></p>
    </AuthLinks>
  </AuthCard>;
}
