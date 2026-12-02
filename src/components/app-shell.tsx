import { LearnerAppShell } from "@/components/learner-app-shell";

export function AppShell({
  children,
  learnerName,
  authenticated,
}: {
  children: React.ReactNode;
  learnerName?: string;
  authenticated?: boolean;
}) {
  return <LearnerAppShell learnerName={learnerName} authenticated={authenticated}>{children}</LearnerAppShell>;
}
