"use client";

import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";

export function AuthSubmit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#35216B] px-4 text-sm font-semibold text-white hover:bg-[#7655D9] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7655D9]/20 disabled:cursor-wait disabled:opacity-70">{pending ? "Please wait…" : children}</button>;
}
