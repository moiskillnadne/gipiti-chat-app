import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { moneySchema } from "@/server/api/v1/_schemas/money";

const MAX_API_KEY_NAME_LENGTH = 64;
const MAX_KEY_ID_LENGTH = 64;

export const KNOWN_API_KEY_STATUSES = ["active", "revoked", "expired"] as const;

export const KNOWN_API_KEY_ACCESS_STATES = [
  "available",
  "email_not_verified",
  // No longer produced: the payment threshold replaced the subscription rule.
  // Kept so a client that knows the value still decodes the enum.
  "subscription_required",
  "purchase_required",
  "no_balance",
  "disabled",
] as const;

/** `data.reason` of a 403 from the API key endpoints. */
export const KNOWN_API_KEY_FORBIDDEN_REASONS = [
  "api_keys_unavailable",
  "email_not_verified",
  // No longer produced (see `KNOWN_API_KEY_ACCESS_STATES`).
  "subscription_required",
  "purchase_required",
  "no_balance",
  "invalid_password",
  "password_not_set",
  "cross_site_request",
] as const;

/** `data.reason` of a 409 from `POST /me/api-keys`. */
export const KNOWN_API_KEY_CONFLICT_REASONS = [
  "api_key_limit_reached",
] as const;

/** `data.reason` of a 400 that the API key rules (not the schema) refuse. */
export const KNOWN_API_KEY_BAD_REQUEST_REASONS = [
  "invalid_name",
  "invalid_spend_limit",
  "invalid_expiry",
] as const;

const isoDate = z.string().meta({ description: "ISO 8601, UTC." });

export const apiKeyForbiddenDataSchema = z.object({
  reason: openEnum(KNOWN_API_KEY_FORBIDDEN_REASONS),
  paid: moneySchema.optional().meta({
    description:
      "With `purchase_required`: what the account has paid in total (card charges minus refunds, RUB).",
  }),
  required: moneySchema.optional().meta({
    description: "With `purchase_required`: what an API key needs paid.",
  }),
});

export const apiKeyConflictDataSchema = z.object({
  reason: openEnum(KNOWN_API_KEY_CONFLICT_REASONS),
  limit: z.number().int().meta({
    description: "How many active keys an account may hold.",
  }),
});

export const apiKeyBadRequestDataSchema = z.object({
  reason: openEnum(KNOWN_API_KEY_BAD_REQUEST_REASONS),
});

export const apiKeyTooManyRequestsDataSchema = z
  .object({
    retryAfterSeconds: z.number().int().optional().meta({
      description: "Seconds until a new request may succeed.",
    }),
  })
  .optional();

export const apiKeySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  displayKey: z.string().meta({
    description:
      "The masked key, for recognising it in a list: `sk-gipiti-Xk3f…a91Q`. The full key is shown once, when it is created.",
  }),
  status: openEnum(KNOWN_API_KEY_STATUSES).meta({
    description:
      "`revoked` and `expired` keys stay listed and cannot be used or edited again.",
  }),
  spendLimit: moneySchema.nullable().meta({
    description:
      "The most the key may spend in a calendar month, in the account's currency. Null: no limit.",
  }),
  spentThisMonth: moneySchema.nullable().meta({
    description:
      "What the key has spent this calendar month. Null when the account has no balance yet.",
  }),
  expiresAt: isoDate.nullable(),
  createdAt: isoDate,
  lastUsedAt: isoDate.nullable().meta({
    description: "Updated at most every 5 minutes.",
  }),
  revokedAt: isoDate.nullable(),
  answerErrorsAsText: z.boolean().meta({
    description:
      "The public API answers this key's access and money refusals as a normal 200 model answer whose text is the reason, for chat clients that do not show API errors. Off by default.",
  }),
});

export type ApiKeyDto = z.infer<typeof apiKeySchema>;

export const apiKeyListSchema = z.object({
  items: z.array(apiKeySchema).meta({
    description:
      "Every key, newest first, revoked and expired ones included. Empty while `access.state` is `disabled`.",
  }),
  access: z.object({
    payments: z
      .object({
        paid: moneySchema.meta({
          description:
            "What the account has paid in total: card charges for subscriptions and top-ups minus refunds, RUB. Bonuses do not count.",
        }),
        required: moneySchema.meta({
          description: "The total an API key needs paid.",
        }),
      })
      .nullable()
      .optional()
      .meta({
        description:
          "Progress toward the payment threshold. Null while `state` is `disabled`.",
      }),
    state: openEnum(KNOWN_API_KEY_ACCESS_STATES).meta({
      description:
        "Whether a key may be created now: `available`; `email_not_verified` (confirm the email first); `purchase_required` (keys work once the account has paid 500 RUB in total, by subscription or top-up; see `access.payments`); `no_balance` (the balance must be positive); `disabled` (the feature is off for this account).",
    }),
  }),
  limits: z.object({
    maxKeys: z.number().int().meta({
      description: "How many active keys an account may hold.",
    }),
  }),
  baseUrl: z.string().meta({
    description: "The base URL of the public API, for a client's settings.",
  }),
  summary: z.object({
    activeCount: z.number().int(),
    spentThisMonth: moneySchema.nullable().meta({
      description: "All keys together. Null when the account has no balance.",
    }),
  }),
});

export type ApiKeyListDto = z.infer<typeof apiKeyListSchema>;

const nameField = z.string().trim().min(1).max(MAX_API_KEY_NAME_LENGTH);
const spendLimitField = z.number().int().positive().nullable();
const expiresAtField = z.iso.datetime({ offset: true }).nullable();
const answerErrorsAsTextField = z.boolean().meta({
  description:
    "Answer this key's access and money refusals as a normal model answer (header `x-gipiti-error-code` carries the code).",
});

export const createApiKeyInputSchema = z.object({
  name: nameField.meta({
    description: "1 to 64 characters after trimming spaces.",
  }),
  spendLimitMinor: spendLimitField.optional().meta({
    description:
      "The monthly limit in minor units of the account's currency (kopecks for RUB). Null or absent: no limit.",
  }),
  expiresAt: expiresAtField.optional().meta({
    description: "ISO 8601 date-time in the future. Null or absent: never.",
  }),
  answerErrorsAsText: answerErrorsAsTextField.optional().meta({
    description: "Absent: off.",
  }),
  password: z.string().min(1).max(256).meta({
    description:
      "The account password. A key is issued only on proof of it, so a stolen session alone cannot make one.",
  }),
});

export const createApiKeyOutputSchema = z.object({
  key: apiKeySchema,
  secret: z.string().meta({
    description:
      "The full key. This response is the only time it is ever shown; it cannot be recovered later.",
  }),
});

export const apiKeyIdInputSchema = z.object({
  // Not `z.uuid()`: a malformed id is a 404, like a missing one.
  keyId: z.string().min(1).max(MAX_KEY_ID_LENGTH),
});

export const updateApiKeyInputSchema = apiKeyIdInputSchema.extend({
  name: nameField.optional(),
  spendLimitMinor: spendLimitField.optional().meta({
    description: "`null` removes the limit.",
  }),
  expiresAt: expiresAtField.optional().meta({
    description: "`null` removes the expiry.",
  }),
  answerErrorsAsText: answerErrorsAsTextField.optional(),
});
