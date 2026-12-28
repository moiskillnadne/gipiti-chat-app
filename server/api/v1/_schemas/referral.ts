import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { moneySchema } from "@/server/api/v1/_schemas/money";

export const referralTermsSchema = z.object({
  percent: z.number().int(),
  max: moneySchema.meta({ description: "The most each side gets." }),
  minPayment: moneySchema.meta({
    description: "The smallest first payment that earns a bonus.",
  }),
});

export const referralFriendSchema = z.object({
  joinedAt: z.string().meta({
    description:
      "The day the account was made, `YYYY-MM-DD` by Moscow time. No time of day on purpose.",
  }),
  status: openEnum([
    "registered",
    "awaiting_payout",
    "paid",
    "refunded",
    "limit",
    "not_counted",
  ]),
  bonus: moneySchema.nullable().meta({
    description:
      "What the caller got (`paid`) or is to get (`awaiting_payout`), else null.",
  }),
  payoutAt: z.string().nullable().meta({
    description:
      "The day a held bonus is due, `YYYY-MM-DD` by Moscow time, only for `awaiting_payout`.",
  }),
});

export const referralSummarySchema = z.object({
  access: z.object({
    state: openEnum(["available", "email_not_verified", "unavailable"]),
  }),
  link: z
    .string()
    .nullable()
    .meta({ description: "Null unless the state is `available`." }),
  terms: referralTermsSchema.extend({
    holdDays: z.number().int(),
    monthlyFriendLimit: z.number().int(),
  }),
  earned: moneySchema,
  pending: moneySchema,
  friends: z.array(referralFriendSchema).meta({
    description:
      "The newest 100 invited accounts. Nothing identifies a friend.",
  }),
});

export type ReferralSummaryDtoShape = z.infer<typeof referralSummarySchema>;
