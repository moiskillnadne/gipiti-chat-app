import { z } from "zod/v4";

import { topupBoundsSchema } from "@/server/api/v1/_schemas/me";

/** What the payment window of the chat is shown with. No prices, no links. */
export const paywallSchema = z.object({
  isEligible: z.boolean().meta({
    description:
      "The account may be shown the payment window: the feature is on for it, it has never paid by card (refunds taken off), it holds no subscription and its balance is in RUB.",
  }),
  isPreviewAllowed: z.boolean().meta({
    description:
      "A tester may open the window by hand although the account is not eligible.",
  }),
  isEmailBonusOffered: z.boolean().meta({
    description: "Confirming the email would pay this account the bonus.",
  }),
  hasFirstPaymentBonus: z.boolean().meta({
    description: "The invited friend's bonus for the first payment is ahead.",
  }),
  hasAlternativePaymentMethods: z.boolean().meta({
    description: "A top-up may also be paid by methods other than a card.",
  }),
  hasSubscriptionAlternativePaymentMethods: z.boolean().meta({
    description:
      "A subscription may also be bought with SBP or T-Pay, not only with a card.",
  }),
  topup: topupBoundsSchema.nullable().meta({
    description: "As `topup` of `GET /me`.",
  }),
});

export type PaywallOutput = z.infer<typeof paywallSchema>;
