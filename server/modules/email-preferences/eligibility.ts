import type { User } from "@/server/db/schema";

export type LettersAccountFacts = Pick<
  User,
  "deletedAt" | "emailVerified" | "signupBonusWithheldReason"
>;

/**
 * Whether the account has anything to do with the letters at all: a deleted one
 * and one whose welcome bonus was withheld get no letter and see no trace of
 * them. Testers count as anybody else.
 */
export const isLettersAccount = <Account extends LettersAccountFacts>(
  account: Account | null | undefined
): account is Account =>
  Boolean(account) &&
  account?.deletedAt === null &&
  account.signupBonusWithheldReason === null;

/** Whether letters may be sent to the account: also needs a confirmed address. */
export const isEligibleForLetters = <Account extends LettersAccountFacts>(
  account: Account | null | undefined
): account is Account => isLettersAccount(account) && account.emailVerified;
