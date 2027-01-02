import type { EmailConsent } from "@/server/db/schema";

/** How long an unsubscribe made by a link can be taken back by a link. */
export const RESUBSCRIBE_WINDOW_MS = 60 * 60 * 1000;

/**
 * Whether the consent in force is a withdrawal a link has just made. Anything
 * else must not be undone by a link: an old or forwarded letter would subscribe
 * a person again.
 */
export const isRecentLinkWithdrawal = (
  latest: Pick<EmailConsent, "isGranted" | "source" | "createdAt"> | undefined,
  now: Date
): boolean =>
  latest !== undefined &&
  !latest.isGranted &&
  (latest.source === "email_link" || latest.source === "one_click") &&
  now.getTime() - latest.createdAt.getTime() < RESUBSCRIBE_WINDOW_MS;
