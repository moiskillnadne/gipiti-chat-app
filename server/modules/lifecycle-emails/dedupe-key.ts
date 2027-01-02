import type { EmailKind } from "@/server/db/schema";
import type { LetterFacts } from "@/server/modules/lifecycle-emails/letter-facts";

/**
 * Account, letter and period: one letter per key, and the key Resend gets.
 * Letter 4 is once per low-balance episode, letter 5 once per break.
 */
export const dedupeKey = (
  kind: EmailKind,
  { userId, lowBalanceSince, lastMessageAt }: LetterFacts
): string => {
  const base = `${kind}:${userId}`;
  if (kind === "low_balance") {
    return `${base}:${lowBalanceSince?.toISOString()}`;
  }

  return kind === "win_back"
    ? `${base}:${lastMessageAt?.toISOString().slice(0, 10)}`
    : base;
};
