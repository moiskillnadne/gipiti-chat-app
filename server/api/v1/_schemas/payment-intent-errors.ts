import {
  paymentIntentBadRequestDataSchema,
  paymentIntentConflictDataSchema,
  paymentIntentForbiddenDataSchema,
  paymentIntentTooManyRequestsDataSchema,
} from "@/server/api/v1/_schemas/payment-intent";

/** The errors of the payment-intent endpoints that say why in `data`. */

export const paymentIntentBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The payment intent cannot be made.",
    data: paymentIntentBadRequestDataSchema,
  },
} as const;

export const paymentIntentForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: paymentIntentForbiddenDataSchema,
  },
} as const;

export const paymentIntentConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The request conflicts with an earlier one or with the account.",
    data: paymentIntentConflictDataSchema,
  },
} as const;

export const paymentIntentTooManyRequestsWithRetry = {
  TOO_MANY_REQUESTS: {
    status: 429,
    message: "Too many requests. Try again later.",
    data: paymentIntentTooManyRequestsDataSchema,
  },
} as const;
