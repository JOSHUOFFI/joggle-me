import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

const errorMessages: Record<string, string> = {
  validation: "Check the information and try again.",
  signup: "We could not create the account. The email may already be registered.",
  credentials: "Email or password is incorrect, or the email is not verified yet.",
  callback: "That verification or reset link is invalid or expired. Request a new one.",
  session: "Your secure session has expired. Please sign in again.",
  claim: "Your account was signed in, but the current guest workspace could not be linked. Keep using it and retry from the dashboard.",
  request: "We could not send the reset email. Please try again.",
  update: "We could not update the password. Please request a new reset link.",
};

export function AuthCard({
  title,
  description,
  error,
  message,
  children,
}: {
  title: string;
  description: string;
  error?: string;
  message?: string;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#F7F7FC] px-4 py-12 text-[#17152A]">
      <div className="mx-auto max-w-md">
        <Link href="/" className="mb-8 inline-flex"><Logo variant="responsive" tone="auto" /></Link>
        <section className="rounded-2xl border border-[#ECEAF5] bg-white p-6 shadow-[0_12px_40px_rgba(53,33,107,0.07)] sm:p-8">
          <h1 className="text-2xl font-black text-[#35216B]">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-[#77758A]">{description}</p>
          {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800">{errorMessages[error] ?? "Something went wrong. Please try again."}</p>}
          {message && <p role="status" className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
          <div className="mt-6">{children}</div>
        </section>
      </div>
    </main>
  );
}

export function AuthField({
  label,
  name,
  type = "text",
  autoComplete,
  minLength,
}: {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  minLength?: number;
}) {
  return (
    <label className="block text-sm font-semibold text-[#35216B]">
      {label}
      <input
        className="mt-2 h-11 w-full rounded-xl border border-[#DDD8EF] bg-white px-3 text-sm text-[#17152A] outline-none focus:border-[#7655D9] focus:ring-4 focus:ring-[#7655D9]/10"
        name={name}
        type={type}
        autoComplete={autoComplete}
        minLength={minLength}
        required
      />
    </label>
  );
}

export function AuthLinks({ children }: { children: ReactNode }) {
  return <div className="mt-5 space-y-2 text-sm text-[#6745C4]">{children}</div>;
}
