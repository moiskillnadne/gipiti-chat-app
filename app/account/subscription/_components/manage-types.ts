import type { SubscriptionDto } from "@/client/shared/api/types";

/** The discount the window may offer, and what its texts are written with. */
export type CancelOffer = NonNullable<SubscriptionDto["discountOffer"]> & {
  billingPeriod: string;
  minorUnits: number;
};

/** Server-formatted strings handed to the cancel flow dialog. */
export type CancelDialogData = {
  /** Full period-end date, e.g. "1 июня 2026 г." */
  dateFull: string;
  /** Short period-end date, e.g. "1 июня". */
  dateShort: string;
  /** Formatted subscription-pool remainder (burns at period end). */
  subAmount: string;
  /** Formatted top-up pool remainder (stays on the balance); null when it is not above zero. */
  topupAmount: string | null;
  cardMask: string | null;
  /**
   * The paid period has ended: a past-due subscription (cancelling closes it at
   * once) or an `active` one whose renewal has not arrived.
   */
  isPeriodOver: boolean;
  /** An `active` subscription whose period ended with no renewal. */
  isRenewalOverdue: boolean;
  /** What a cancel during a discount keeps; null without one. */
  discountText: string | null;
  /** With an offer the window has two cards; without one it is as ever. */
  offer: CancelOffer | null;
};

/** Server-formatted strings handed to the resume dialog. */
export type ResumeDialogData = {
  /** The discount a resume keeps; null without one. */
  discountText: string | null;
  /** Full period-end date — the next charge date after resuming. */
  dateFull: string;
  /** What the next charge will be, e.g. "1 999 ₽". */
  priceText: string;
  cardMask: string | null;
};
