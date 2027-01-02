import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import {
  limitQuerySchema,
  pageOutputSchema,
  pageQuerySchema,
} from "@/server/api/_kit/pagination";
import { balanceSchema } from "@/server/api/v1/_schemas/me";
import { moneySchema } from "@/server/api/v1/_schemas/money";
import { KNOWN_BILLING_PERIODS } from "@/server/api/v1/_schemas/plan";

export const KNOWN_TRANSACTION_TYPES = [
  "welcome",
  "email_bonus",
  "quiz_bonus",
  "subscription_renewal",
  "subscription_purchase",
  "topup_purchase",
  "usage_debit",
  "refund",
  "adjustment",
  "debt_repayment",
  "referral_friend_bonus",
  "referral_bonus",
] as const;

export const KNOWN_BALANCE_POOLS = ["subscription", "topup"] as const;

export const KNOWN_CARD_PAYMENT_TYPES = [
  "subscription_purchase",
  "subscription_renewal",
  "topup_purchase",
] as const;

export const KNOWN_SUBSCRIPTION_STATUSES = [
  "active",
  "past_due",
  "cancelled",
  "expired",
] as const;

export const KNOWN_SUBSCRIPTION_STATES = [
  "active",
  "cancelled",
  "past_due",
  "none",
] as const;

/** `data.reason` of a 400 from the two cursor lists of `/me/billing`. */
export const KNOWN_BILLING_LIST_BAD_REQUEST_REASONS = [
  "invalid_cursor",
] as const;

export const billingListBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_BILLING_LIST_BAD_REQUEST_REASONS),
});

/** `data.reason` of a 400 from the monthly spend reads of `/me/billing`. */
export const KNOWN_BILLING_MONTH_BAD_REQUEST_REASONS = [
  "invalid_month",
] as const;

export const billingMonthBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_BILLING_MONTH_BAD_REQUEST_REASONS),
});

const isoDate = z.string().meta({ description: "ISO 8601, UTC." });

export const billingBalanceSchema = z.object({
  balance: balanceSchema
    .nullable()
    .meta({ description: "Null until the account has a balance row." }),
  spend: z
    .object({
      spentPercent: z.number().int().min(0).max(100).meta({
        description:
          "Share of the balance granted by the last credit that is already spent, rounded.",
      }),
      epochKey: z.string().meta({
        description:
          "Identifies the balance period since the last credit. It changes when a new credit lands, which is when spend warnings start over.",
      }),
    })
    .nullable()
    .meta({ description: "Null exactly when `balance` is." }),
});

export const transactionSchema = z.object({
  id: z.uuid(),
  type: openEnum(KNOWN_TRANSACTION_TYPES),
  pool: openEnum(KNOWN_BALANCE_POOLS).meta({
    description: "The balance pool the transaction changed.",
  }),
  amount: moneySchema.meta({
    description: "Signed: a debit is negative, a credit is positive.",
  }),
  modelId: z.string().nullable().meta({
    description:
      "The model of a usage debit. Usually an id from `GET /models`; a web search or page extraction debit carries `web-search` or `page-read` (`tavily-search` or `tavily-extract` on older rows).",
  }),
  chatTitle: z.string().nullable().meta({
    description: "The title of the chat a usage debit belongs to, if any.",
  }),
  apiKeyName: z.string().nullable().meta({
    description:
      "The current name of the API key the row was made through. Null for a row made in a chat, and for a key that no longer exists.",
  }),
  description: z.string().nullable(),
  createdAt: isoDate,
  modelName: z.string().nullable().meta({
    description:
      "Display name of `modelId`; the id itself when the model is unknown. Null when `modelId` is.",
  }),
  isSubscriptionEnd: z.boolean().meta({
    description:
      "The reset of the subscription pool when a subscription ended. Its `type` is `subscription_renewal`, but nothing was renewed or charged.",
  }),
  chargedAmount: moneySchema.nullable().meta({
    description:
      "What the card was charged for this row; null when no card was charged. For a renewal or purchase `amount` is the change of the balance, not this.",
  }),
  burnedAmount: moneySchema.nullable().meta({
    description:
      "What was left in the subscription pool and burned at a renewal, a purchase or the end of a subscription; null when nothing did.",
  }),
  refundedAmount: moneySchema.nullable().meta({
    description:
      "What a refund returned to the card; `amount` is only what it took from the balance. Null for other rows.",
  }),
  repaidAmount: moneySchema.nullable().meta({
    description:
      "What a debt repayment moved from the subscription pool to the API debt; its `amount` is zero. Null for other rows.",
  }),
});

export type TransactionDto = z.infer<typeof transactionSchema>;

export const transactionListInputSchema = pageQuerySchema.extend({
  source: z.enum(["chat", "api"]).optional().meta({
    description:
      "`chat`: only spends made in the app (usage debits not made through an API key). `api`: only rows made through an API key. Leave it out for every row, including top-ups, bonuses, refunds and pool resets, which appear under neither filter. `totalCount` follows the filter.",
  }),
});

export const transactionListSchema = pageOutputSchema(transactionSchema).extend(
  {
    totalCount: z.number().int().min(0).meta({
      description: "All the caller's transactions, not only this page.",
    }),
  }
);

const SPEND_HISTORY_DEFAULT_LIMIT = 6;

export const spendHistoryInputSchema = z.object({
  limit: limitQuerySchema(SPEND_HISTORY_DEFAULT_LIMIT),
});

export const chatSpendSchema = z.object({
  chatId: z.uuid(),
  title: z.string(),
  model: z.string().nullable().meta({
    description:
      "Display name of the chat model used most recently in the chat.",
  }),
  messages: z.number().int().min(0),
  searches: z.number().int().min(0),
  images: z.number().int().min(0),
  videos: z.number().int().min(0),
  total: moneySchema,
  lastActivityAt: isoDate,
});

export type ChatSpendDto = z.infer<typeof chatSpendSchema>;

export const spendHistorySchema = z.object({
  items: z.array(chatSpendSchema).meta({
    description:
      "The chats with the most recent spend, newest first, from the latest 500 usage debits.",
  }),
  recentSpend: moneySchema.meta({
    description: "Total spent on usage over the last seven days.",
  }),
});

export const KNOWN_SPENDING_TYPES = [
  "text",
  "image",
  "video",
  "search",
  "api",
] as const;

export const KNOWN_SPENDING_ITEM_KINDS = ["chat", "api_key"] as const;

const monthString = z.string().meta({
  description: "A calendar month by Moscow time (UTC+3), `YYYY-MM`.",
});

export const spendingInputSchema = z.object({
  month: z.string().optional().meta({
    description:
      "`YYYY-MM`, years 2000 to 2099, by Moscow time. Leave it out for the current month. A future month is empty.",
  }),
});

export const spendingSchema = z.object({
  month: monthString,
  total: moneySchema,
  byType: z
    .array(
      z.object({
        type: openEnum(KNOWN_SPENDING_TYPES),
        amount: moneySchema,
      })
    )
    .meta({
      description:
        "Only the types with spend, largest first; the amounts add up to `total`. `api` is everything made through an API key. An image made by a tool inside a text chat is part of `text`.",
    }),
  firstMonth: monthString.nullable().meta({
    description:
      "The month of the account's earliest spend, `YYYY-MM`; null when it never spent.",
  }),
});

export type SpendingDto = z.infer<typeof spendingSchema>;

const count = z.number().int().min(0);

export const spendingItemSchema = z.object({
  kind: openEnum(KNOWN_SPENDING_ITEM_KINDS),
  id: z.uuid().nullable().meta({
    description:
      "The chat or API key. Null for the deleted ones, which are one item per day and kind.",
  }),
  title: z.string().nullable().meta({
    description:
      "The chat's title or the key's current name; null when `id` is.",
  }),
  modelName: z.string().nullable().meta({
    description:
      "Display name of the model used most recently that day, web search aside.",
  }),
  amount: moneySchema,
  counts: z.object({
    messages: count,
    images: count,
    videos: count,
    searches: count,
    requests: count.meta({
      description: "Charged API requests; zero for a chat.",
    }),
  }),
  lastAt: isoDate,
});

export type SpendingItemDto = z.infer<typeof spendingItemSchema>;

export const spendingDaysSchema = z.object({
  month: monthString,
  days: z
    .array(
      z.object({
        date: z.string().meta({
          description: "A calendar day by Moscow time, `YYYY-MM-DD`.",
        }),
        items: z.array(spendingItemSchema).meta({
          description: "Newest activity first.",
        }),
      })
    )
    .meta({ description: "Newest day first; only days with spend." }),
  isTruncated: z.boolean().meta({
    description:
      "True when the month has more than 1000 items: only the newest are kept, so the oldest day listed may be incomplete and earlier days may be missing entirely. The full total of the month is in GET /me/billing/spending.",
  }),
});

export type SpendingDaysDto = z.infer<typeof spendingDaysSchema>;

export const cardPaymentSchema = z.object({
  id: z.uuid(),
  type: openEnum(KNOWN_CARD_PAYMENT_TYPES),
  charged: moneySchema.meta({
    description:
      "What the card was charged. A later refund does not change it.",
  }),
  createdAt: isoDate,
});

export type CardPaymentDto = z.infer<typeof cardPaymentSchema>;

export const cardPaymentListInputSchema = pageQuerySchema;

export const cardPaymentListSchema = pageOutputSchema(cardPaymentSchema);

export const KNOWN_SUBSCRIPTION_DISCOUNT_STATUSES = [
  "pending",
  "active",
] as const;

/** What `POST /me/subscription/discount` came to. */
export const KNOWN_DISCOUNT_OUTCOMES = [
  "accepted",
  "already_accepted",
  "not_eligible",
  "declined",
  "unknown",
] as const;

const discountChargeDates = z.array(isoDate);

export const discountOfferSchema = z.object({
  price: moneySchema.meta({ description: "One discounted charge." }),
  fullPrice: moneySchema.meta({
    description:
      "The plan price: what each discounted charge still puts on the balance, and what is charged after them.",
  }),
  totalCharges: z.number().int().min(1),
  chargeDates: discountChargeDates.meta({
    description: "When each discounted charge is due, the first one first.",
  }),
  fullPriceDate: isoDate.meta({
    description: "The first charge at the full price again. ISO 8601, UTC.",
  }),
});

export type DiscountOfferDto = z.infer<typeof discountOfferSchema>;

export const subscriptionDiscountSchema = z.object({
  status: openEnum(KNOWN_SUBSCRIPTION_DISCOUNT_STATUSES).meta({
    description:
      "`active`: the next charges are at `price`. `pending`: the payment provider has not confirmed the discount yet, so the next charge is either `price` or the full one. One of: pending, active. Clients must accept other values.",
  }),
  price: moneySchema.meta({ description: "One discounted charge." }),
  chargesLeft: z.number().int().min(1),
  totalCharges: z.number().int().min(1),
  chargeDates: discountChargeDates.meta({
    description:
      "When each charge that is left is due, the next one first. For a cancelled subscription they count from `currentPeriodEnd`, where a resume starts. While `state` is `past_due` or a renewal is late, the first date may have passed; do not present a past date as the next charge.",
  }),
  fullPriceDate: isoDate.meta({
    description: "The first charge at the full price again. ISO 8601, UTC.",
  }),
});

export const subscriptionSchema = z.object({
  planCode: z.string().meta({ description: "For example `basic_monthly`." }),
  displayName: z.string().nullable(),
  billingPeriod: openEnum(KNOWN_BILLING_PERIODS),
  status: openEnum(KNOWN_SUBSCRIPTION_STATUSES).meta({
    description: "The stored status of the subscription.",
  }),
  state: openEnum(KNOWN_SUBSCRIPTION_STATES).meta({
    description:
      "What the status and the dates mean for the user, as the website decides it: `active`; `cancelled` (will not renew, access until `currentPeriodEnd`); `past_due` (the last charge failed); `none` (the subscription has ended or expired, the user is on the free tier). Clients show this and do not derive it again. Use `state`, not `hasActiveSubscription` of `GET /me`, for what to render: `state` ignores a period end that has passed unless the subscription is cancelled, so until the renewal webhook or cron runs the two can differ.",
  }),
  currentPeriodStart: isoDate,
  currentPeriodEnd: isoDate,
  cancelAtPeriodEnd: z.boolean(),
  cancelledAt: isoDate.nullable(),
  price: moneySchema.nullable().meta({
    description:
      "The plan price per billing period in the account's currency; null when the plan has no active price in it.",
  }),
  nextPayment: z
    .object({
      date: isoDate,
      amount: moneySchema.nullable(),
    })
    .nullable()
    .meta({
      description:
        "The next charge. `amount` is the discounted price while `discount` has charges left. For `past_due` it is the next retry and `amount` is null; `amount` is also null while `discount.status` is `pending`, when it is not known which price will be charged. Null when `state` is `cancelled` or `none`.",
    }),
  cardMask: z.string().nullable().meta({
    description:
      "The masked card number of the payment method, if one is stored.",
  }),
  discount: subscriptionDiscountSchema.nullable().meta({
    description:
      "The discount taken instead of cancelling, while it has charges left. Null otherwise.",
  }),
  discountOffer: discountOfferSchema.nullable().meta({
    description:
      "The discount that may be offered to a user who is cancelling, taken with `POST /me/subscription/discount`. Null when there is none to offer, or when that could not be learned in time. Computed by `GET /me/subscription` and that POST only; null in every other answer.",
  }),
});

export type SubscriptionDto = z.infer<typeof subscriptionSchema>;

export const meSubscriptionSchema = z.object({
  subscription: subscriptionSchema.nullable().meta({
    description: "Null when the account never had a subscription.",
  }),
});

export const acceptDiscountSchema = z.object({
  outcome: openEnum(KNOWN_DISCOUNT_OUTCOMES).meta({
    description:
      "`accepted` and `already_accepted`: the discount is on. `not_eligible` and `declined`: nothing changed. `unknown`: the payment provider did not answer; nothing was charged, and sending the request again is safe. One of: accepted, already_accepted, not_eligible, declined, unknown. Clients must accept other values.",
  }),
  subscription: subscriptionSchema.nullable().meta({
    description: "The subscription as it is after the request.",
  }),
});
