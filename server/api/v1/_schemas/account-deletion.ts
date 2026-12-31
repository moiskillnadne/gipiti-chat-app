import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { moneySchema } from "@/server/api/v1/_schemas/money";

/** Exactly one of the two, by whether the account has a password. */
export const deleteAccountInputSchema = z
  .object({
    password: z.string().min(1).max(256).optional(),
    code: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    expectedForfeitMinor: z.number().int().min(0).optional().meta({
      description:
        "The remainder the person was shown and agreed to lose, in minor units (`GET /me/billing/balance`). Required when the balance is above zero.",
    }),
  })
  .refine(
    ({ password, code }) => (password === undefined) !== (code === undefined),
    { message: "Send either `password` or `code`." }
  )
  .meta({
    description: "Either `password` or `code`, never both.",
  });

export const accountDeletionForbiddenError = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: z
      .object({
        reason: openEnum([
          "account_deletion_unavailable",
          "invalid_password",
          "invalid_code",
          "cross_site_request",
        ] as const),
      })
      .optional(),
  },
} as const;

export const balanceChangedError = {
  CONFLICT: {
    status: 409,
    message: "The request conflicts with the state of the account.",
    data: z.object({
      reason: openEnum(["balance_changed"] as const),
      balance: moneySchema,
    }),
  },
} as const;

/** `try_later`: the database was busy and nothing was deleted. */
export const deletionUnavailableError = {
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: "The service is temporarily unavailable.",
    data: z.object({ reason: openEnum(["try_later"] as const) }).optional(),
  },
} as const;

export const passwordRequiredError = {
  CONFLICT: {
    status: 409,
    message: "The request conflicts with the state of the account.",
    data: z.object({
      reason: openEnum(["password_required"] as const),
    }),
  },
} as const;

export const subscriptionNotCancelledError = {
  UPSTREAM_ERROR: {
    status: 502,
    message: "A service this request depends on failed. Try again.",
    data: z.object({
      reason: openEnum(["subscription_not_cancelled"] as const),
    }),
  },
} as const;
