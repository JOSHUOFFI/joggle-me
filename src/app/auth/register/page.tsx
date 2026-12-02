import Link from "next/link";
import { AuthCard, AuthField, AuthLinks } from "@/components/auth/auth-card";
import { AuthSubmit } from "@/components/auth/auth-submit";
import { registerLearnerAction } from "@/lib/actions/auth";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <AuthCard title="Create your learner account" description="Register with your email and a password. We will email a verification link before activating your account." error={error}>
    <form action={registerLearnerAction} className="space-y-4">
      <AuthField label="Full name" name="fullName" autoComplete="name" />
      <AuthField label="Email" name="email" type="email" autoComplete="email" />
      <AuthField label="Password (at least 12 characters)" name="password" type="password" autoComplete="new-password" minLength={12} />
      <AuthSubmit>Create account</AuthSubmit>
    </form>
    <AuthLinks><p>Already registered? <Link href="/auth/login" className="font-semibold">Sign in</Link></p></AuthLinks>
  </AuthCard>;
}
