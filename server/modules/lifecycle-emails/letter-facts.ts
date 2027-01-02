import type { EmailKind } from "@/server/db/schema";

export type TipKind = Exclude<EmailKind, "welcome">;

/** A letter of the account: sent, given up or still on its way. */
export type PastLetter = {
  kind: EmailKind;
  /** When it was sent, or else first tried. */
  at: Date;
};

/** Everything the choice of a letter depends on. */
export type LetterFacts = {
  userId: string;
  isEligible: boolean;
  isFlagOn: boolean;
  /** Of the consent in force; null when not subscribed. */
  consentedAt: Date | null;
  /** A complaint or a dead address: no tips ever again. */
  isStopped: boolean;
  seriesStartedAt: Date | null;
  sends: PastLetter[];
  lowBalanceSince: Date | null;
  balance: { currencyCode: string; totalMinor: number } | null;
  /** The next charge of a subscription that will renew. */
  nextRenewalAt: Date | null;
  /** The latest chat turn: a message still there or a charge for one. */
  lastWroteAt: Date | null;
};
