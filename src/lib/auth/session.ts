export function hasVerifiedEmail<T extends { email_confirmed_at?: string | null }>(
  user: T | null | undefined,
): user is T & { email_confirmed_at: string } {
  return typeof user?.email_confirmed_at === "string";
}
