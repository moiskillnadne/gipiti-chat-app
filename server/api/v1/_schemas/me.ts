import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { moneySchema } from "@/server/api/v1/_schemas/money";
import { referralTermsSchema } from "@/server/api/v1/_schemas/referral";

export const balanceSchema = z.object({
  subscription: moneySchema.meta({
    description: "Credited on each renewal; spent first; reset on renewal.",
  }),
  topup: moneySchema.meta({
    description: "Top-ups and bonuses; never resets.",
  }),
  total: moneySchema,
});

/** The smallest and the largest one-time top-up; `/me/paywall` answers it too. */
export const topupBoundsSchema = z.object({
  min: moneySchema,
  max: moneySchema,
});

/** The signed-in user, read from the database on every call. */
export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  isTester: z.boolean(),
  hasActiveSubscription: z.boolean().meta({
    description:
      "A login-time style flag: true when a subscription has status `active` and its period end is still in the future. It can differ from `state` of `GET /me/subscription` between the period end and the renewal. Use `state` to decide what to show; a top-up does not depend on it.",
  }),
  balance: balanceSchema
    .nullable()
    .meta({ description: "Null until the account has a balance row." }),
  topup: topupBoundsSchema.nullable().meta({
    description:
      "The smallest and the largest one-time top-up this user may make, in the currency the payment widget charges. The amount must be a whole number of major units (750 RUB is accepted, 750.50 is refused). Null when the balance is in another currency, where a top-up is refused. A top-up is offered when this is not null, with or without a subscription. A tester's minimum is lower.",
  }),
  signupBonuses: openEnum(["available", "withheld"]).optional().meta({
    description:
      "Whether the new-user bonuses (welcome, email confirmation, quiz) are credited to this account: `available`, or `withheld` when the sign-up repeated a mailbox, device or address that already received them. The reason is not exposed. Absent in older servers: treat as `available`.",
  }),
  firstPaymentBonus: referralTermsSchema.nullable().optional().meta({
    description:
      "Set while the next payment can still earn the invited friend's bonus: the account came through an invite link and has no qualifying payment yet. Absent in older servers: treat as null.",
  }),
  features: z.object({
    topup: z.boolean().meta({
      description:
        "One-time balance top-up is offered to this user (the balance is in RUB). Always equal to `topup` being non-null.",
    }),
    accountDeletion: z.boolean().optional().meta({
      description:
        "Account deletion (`POST /me/deletion`) is offered to this user; while false, it and `POST /me/deletion/code` answer 403 `account_deletion_unavailable`. It does not say whether a password or an emailed code will be needed: `hasPassword` of `GET /me/sign-in-methods` does. Absent in older servers: treat as false.",
    }),
  }),
});

export type Me = z.infer<typeof meSchema>;
