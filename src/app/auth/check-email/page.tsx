import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";

export default function CheckEmailPage() {
  return <AuthCard title="Check your email" description="We sent a verification link. Open it on this device to verify your address and return to JOGGLE ME.">
    <p className="text-sm text-[#77758A]">If you do not see the email, check your spam folder or ask for a new registration attempt.</p>
    <p className="mt-5 text-sm"><Link href="/auth/login" className="font-semibold text-[#6745C4]">Return to sign in</Link></p>
  </AuthCard>;
}
