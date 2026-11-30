import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  notFoundError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import {
  createPaymentIntentInputSchema,
  paymentIntentIdInputSchema,
  paymentIntentSchema,
  paymentIntentStatusSchema,
} from "@/server/api/v1/_schemas/payment-intent";
import {
  paymentIntentBadRequestWithReason,
  paymentIntentConflictWithReason,
  paymentIntentForbiddenWithReason,
  paymentIntentTooManyRequestsWithRetry,
} from "@/server/api/v1/_schemas/payment-intent-errors";

const PAYMENT_INTENTS_TAGS = ["payment-intents"];

export const paymentIntentsContract = {
  create: oc
    .errors({
      ...unauthorizedError,
      ...paymentIntentForbiddenWithReason,
      ...paymentIntentBadRequestWithReason,
      ...paymentIntentConflictWithReason,
      ...paymentIntentTooManyRequestsWithRetry,
    })
    .route({
      method: "POST",
      path: "/payment-intents",
      spec: callerAccess("required"),
      inputStructure: "detailed",
      successStatus: 201,
      summary: "Start a payment",
      description: [
        "Makes the intent a client pays through the CloudPayments widget, for a subscription plan or a one-time top-up, and answers with everything the widget needs in `cloudpayments`. Pay it within 30 minutes (`expiresAt`), then poll `GET /payment-intents/{intentId}`.",
        "",
        "The request is checked in this order, and the first failure answers:",
        "1. Authentication, and for a browser session that the request comes from a page of this site (403 `cross_site_request`).",
        "2. The `Idempotency-Key` header: missing is 400 `idempotency_key_required`, one that is not 16 to 128 characters of `A-Z a-z 0-9 _ -` is 400 `idempotency_key_invalid`.",
        "3. A replay. If the caller already made an intent with this key, nothing below runs and nothing counts toward the limit: a different body (kind, plan or amount) is 409 `idempotency_key_mismatch`; the same body answers 201 with the same intent, `cloudpayments` rebuilt, only while the intent can still be paid and was made at most 120 seconds ago; after that, or once it is paid, failed or expired, it is 409 `idempotency_key_spent` (use a fresh key). A replay of a subscription request is answered 409 `already_subscribed` instead when the account has become subscribed in the meantime (see step 4). The key lives as long as the intent does, but it is for a lost answer, not for resuming a checkout later. Use a fresh key for every click, and the same one only to retry a request whose answer was lost.",
        "4. Eligibility, read from the database. Subscription: 400 `invalid_plan` for an unknown plan, an inactive one, one with no RUB price, one only testers may buy, and any plan for an account whose balance is not in RUB (one reason for all five); 409 `already_subscribed` when the account has a subscription whose `state` (`GET /me/subscription`) is `active` or `cancelled`, so a `past_due` account or one with no subscription may buy. Top-up: 403 `topup_unavailable` (the feature is off for the account, or its balance is not in RUB), 403 `subscription_required` (`state` is `none`), 400 `invalid_amount` with `data.min` and `data.max` (as `topup` of `GET /me`) for an amount that is not a whole number of major units or is outside them.",
        "5. The limit: 429 with `data.retryAfterSeconds` at 20 intents made with a key in the last hour. Intents the legacy routes and the renewal notifications made carry no key and do not count.",
        "",
        "The amount of a subscription is the catalog price; the client cannot set it. Needs an access token or a browser session.",
      ].join("\n"),
      tags: PAYMENT_INTENTS_TAGS,
    })
    .input(createPaymentIntentInputSchema)
    .output(paymentIntentSchema),

  get: oc
    .errors({
      ...unauthorizedError,
      ...notFoundError,
      ...paymentIntentTooManyRequestsWithRetry,
    })
    .route({
      method: "GET",
      path: "/payment-intents/{intentId}",
      spec: callerAccess("required"),
      summary: "The status of a payment",
      description: [
        "Poll this after the widget reports success (or fails). Nothing is written by asking: an intent not paid within 30 minutes reads `expired` whether or not the server has stored it. `subscription` and `balance` are the account's subscription and balance as they are now, filled only when `status` is `succeeded`.",
        "",
        "`failed` and `expired` are not final for a top-up: a payment that arrives late still credits the balance and turns the status to `succeeded`. A client that has shown a failure should keep being ready to show the success.",
        "",
        "404 for an unknown intent, which is also the answer for another account's. 429 (with `data.retryAfterSeconds`) when asked too often by the same account. Needs an access token or a browser session.",
      ].join("\n"),
      tags: PAYMENT_INTENTS_TAGS,
    })
    .input(paymentIntentIdInputSchema)
    .output(paymentIntentStatusSchema),
};
