import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { subscriptionSchema } from "@/server/api/v1/_schemas/billing";
import { balanceSchema } from "@/server/api/v1/_schemas/me";
import { moneySchema } from "@/server/api/v1/_schemas/money";

const MAX_PLAN_CODE_LENGTH = 64;

export const KNOWN_PAYMENT_INTENT_KINDS = ["subscription", "topup"] as const;

export const KNOWN_PAYMENT_INTENT_STATUSES = [
  "pending",
  "processing",
  "succeeded",
  "failed",
  "expired",
] as const;

export const KNOWN_PAYMENT_PROVIDERS = ["cloudpayments"] as const;

export const KNOWN_WIDGET_SCHEMES = ["charge"] as const;

export const KNOWN_WIDGET_SKINS = ["classic"] as const;

export const KNOWN_PAYMENT_FAILURE_CODES = [
  "declined",
  "amount_mismatch",
  "unknown",
] as const;

/** `data.reason` of a 400 from `POST /payment-intents` (besides plain validation). */
export const KNOWN_PAYMENT_INTENT_BAD_REQUEST_REASONS = [
  "idempotency_key_required",
  "idempotency_key_invalid",
  "invalid_plan",
  "invalid_amount",
] as const;

/**
 * `data.reason` of a 403 from `POST /payment-intents`. `subscription_required`
 * is no longer produced (a top-up needs no subscription); it stays for old clients.
 */
export const KNOWN_PAYMENT_INTENT_FORBIDDEN_REASONS = [
  "topup_unavailable",
  "subscription_required",
  "cross_site_request",
] as const;

/** `data.reason` of a 409 from `POST /payment-intents`. */
export const KNOWN_PAYMENT_INTENT_CONFLICT_REASONS = [
  "idempotency_key_mismatch",
  "idempotency_key_spent",
  "already_subscribed",
] as const;

const isoDate = z.string().meta({ description: "ISO 8601, UTC." });

export const paymentIntentBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_PAYMENT_INTENT_BAD_REQUEST_REASONS),
  min: moneySchema.optional().meta({
    description:
      "With `invalid_amount`: the smallest top-up this user may make, as in `topup.min` of `GET /me`.",
  }),
  max: moneySchema.optional().meta({
    description:
      "With `invalid_amount`: the largest top-up this user may make.",
  }),
});

export const paymentIntentForbiddenDataSchema = z.object({
  reason: openEnum(KNOWN_PAYMENT_INTENT_FORBIDDEN_REASONS),
});

export const paymentIntentConflictDataSchema = z.object({
  reason: openEnum(KNOWN_PAYMENT_INTENT_CONFLICT_REASONS),
});

export const paymentIntentTooManyRequestsDataSchema = z
  .object({
    retryAfterSeconds: z.number().int().optional().meta({
      description: "Seconds until a new request may succeed.",
    }),
  })
  .optional();

export const createPaymentIntentBodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("subscription"),
    planCode: z.string().min(1).max(MAX_PLAN_CODE_LENGTH).meta({
      description: "`code` of a plan from `GET /plans`.",
    }),
  }),
  z.object({
    kind: z.literal("topup"),
    amountMinor: z.number().int().meta({
      description:
        "The amount in minor units of the account's currency (kopecks for RUB). It must be a whole number of major units inside `topup` of `GET /me`: 75000 is 750 RUB.",
    }),
  }),
]);

export const createPaymentIntentInputSchema = z.object({
  headers: z.object({
    "idempotency-key": z.string().optional().meta({
      description:
        "The `Idempotency-Key` header: 16 to 128 characters of `A-Z a-z 0-9 _ -`, a fresh random value per click, reused only to retry the same request. Required; it is checked after authentication, so a missing or malformed one is a 400 with a `data.reason`.",
    }),
  }),
  body: createPaymentIntentBodySchema,
});

export const paymentIntentIdInputSchema = z.object({
  intentId: z.uuid(),
});

const cloudPaymentsDataSchema = z.record(z.string(), z.unknown()).meta({
  description:
    "Opaque: pass it to the widget as `data`, unchanged. It carries what the payment notifications are matched by (the intent's session, the plan, the receipt and, for a subscription, the recurrence). Its content is the server's and may change; do not read or build it.",
});

export const cloudPaymentsWidgetSchema = z.object({
  publicId: z.string().meta({ description: "The terminal's public id." }),
  scheme: openEnum(KNOWN_WIDGET_SCHEMES).meta({
    description: "The first argument of `widget.pay`.",
  }),
  accountId: z.string(),
  email: z.string(),
  description: z.string().meta({
    description:
      "Shown in the widget: the plan's display name, or the top-up title.",
  }),
  amount: z.number().meta({
    description:
      "In MAJOR units, as the widget takes it: 999 for 999 RUB, never kopecks. Not the same as `amount` of the intent, which is a Money in minor units.",
  }),
  currency: z.string(),
  skin: openEnum(KNOWN_WIDGET_SKINS),
  data: cloudPaymentsDataSchema,
});

export const paymentIntentSchema = z.object({
  id: z.uuid(),
  kind: openEnum(KNOWN_PAYMENT_INTENT_KINDS),
  status: openEnum(KNOWN_PAYMENT_INTENT_STATUSES),
  amount: moneySchema.meta({
    description: "In minor units. `cloudpayments.amount` is in major units.",
  }),
  planCode: z.string().nullable().meta({
    description: "The plan of a subscription intent; null for a top-up.",
  }),
  expiresAt: isoDate.meta({
    description:
      "ISO 8601, UTC. The intent can be paid until then (30 minutes after it was made).",
  }),
  provider: openEnum(KNOWN_PAYMENT_PROVIDERS),
  cloudpayments: cloudPaymentsWidgetSchema.meta({
    description:
      "What to open the CloudPayments widget with: `widget.pay(scheme, { publicId, description, amount, currency, accountId, email, skin, data })`. Built by the server from the catalog price and the account; the client sets none of it.",
  }),
});

export type PaymentIntentDto = z.infer<typeof paymentIntentSchema>;

export const paymentIntentStatusSchema = z.object({
  id: z.uuid(),
  kind: openEnum(KNOWN_PAYMENT_INTENT_KINDS),
  status: openEnum(KNOWN_PAYMENT_INTENT_STATUSES).meta({
    description:
      "`pending` until the payment is reported. An intent not paid within 30 minutes reads `expired`, whether or not the server has stored that yet. For a top-up `failed` and `expired` are not final: a payment that arrives late still credits the balance and turns the status to `succeeded`, so keep asking for a while after the widget reports a failure.",
  }),
  amount: moneySchema,
  expiresAt: isoDate,
  failureCode: openEnum(KNOWN_PAYMENT_FAILURE_CODES).nullable().meta({
    description:
      "Why the payment failed, when it did: `declined` (the provider refused the charge), `amount_mismatch` (a charge for another amount was not credited), `unknown`. Null otherwise.",
  }),
  subscription: subscriptionSchema.nullable().meta({
    description:
      "The account's subscription as it is now, filled only when `status` is `succeeded` and the intent is a subscription; null otherwise.",
  }),
  balance: balanceSchema.nullable().meta({
    description:
      "The account's balance as it is now, filled only when `status` is `succeeded`; null otherwise.",
  }),
});

export type PaymentIntentStatusDto = z.infer<typeof paymentIntentStatusSchema>;
