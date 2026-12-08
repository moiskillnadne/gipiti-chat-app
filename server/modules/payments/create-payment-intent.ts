import { randomBytes } from "node:crypto";

import { db } from "@/server/db/connection";
import { isUniqueViolation } from "@/server/db/unique-violation";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  checkIntentEligibility,
  type IntentEligibility,
} from "@/server/modules/payments/check-intent-eligibility";
import {
  decideReplay,
  type PaymentIntentRequest,
} from "@/server/modules/payments/decide-replay";
import {
  KEYED_INTENT_WINDOW_MS,
  MAX_KEYED_INTENTS_PER_WINDOW,
  PAYMENT_INTENT_TTL_MS,
} from "@/server/modules/payments/payment-intent-policy";
import { findIntentByKey } from "@/server/modules/payments/queries/find-intent-by-key";
import { insertPaymentIntent } from "@/server/modules/payments/queries/insert-payment-intent";
import { listKeyedIntentTimes } from "@/server/modules/payments/queries/list-keyed-intent-times";
import { lockPaymentIntentsOfUser } from "@/server/modules/payments/queries/lock-payment-intents-of-user";
import type {
  IntentPlan,
  PaymentIntentWithPlan,
} from "@/server/modules/payments/queries/payment-intent-with-plan";
import { holdsSubscription } from "@/server/modules/subscription/holds-subscription";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

const SESSION_ID_RANDOM_BYTES = 28;
const MS_PER_SECOND = 1000;

/** An intent with what the widget payload needs besides the row. */
export type PaymentIntentView = PaymentIntentWithPlan & {
  /** From the `User` row, read now. */
  email: string;
  /** Minor-unit exponent of the intent's currency. */
  minorUnits: number;
};

export type CreatePaymentIntentInput = {
  userId: string;
  /** Already checked for shape by the caller. */
  idempotencyKey: string;
  request: PaymentIntentRequest;
  /** The `isTopupEnabled` flag, evaluated for this user. */
  isTopupEnabled: boolean;
};

type RefusedEligibility = Exclude<IntentEligibility, { status: "eligible" }>;

export type CreatePaymentIntentResult =
  | {
      status: "ready";
      view: PaymentIntentView;
      /** True when the key already had its intent and nothing was inserted. */
      isReplay: boolean;
    }
  | { status: "idempotency_key_mismatch" }
  | { status: "idempotency_key_spent" }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | RefusedEligibility;

type InsertOutcome =
  | { kind: "created"; created: PaymentIntentWithPlan }
  | { kind: "existing"; existing: PaymentIntentWithPlan }
  | { kind: "limited"; retryAfterSeconds: number };

/** `ps_` marks a subscription session, `tu_` a top-up one (as the legacy routes). */
const generateSessionId = (kind: PaymentIntentRequest["kind"]): string =>
  `${kind === "topup" ? "tu" : "ps"}_${randomBytes(SESSION_ID_RANDOM_BYTES).toString("hex")}`;

const toIntentPlan = (
  plan: Extract<IntentEligibility, { kind: "subscription" }>["plan"]
): IntentPlan => ({
  code: plan.code,
  displayName: plan.displayName,
  billingPeriod: plan.billingPeriod,
  billingPeriodCount: plan.billingPeriodCount,
});

/**
 * Seconds until the oldest intent that counts leaves the rolling window far
 * enough for one more to fit: the (count - max + 1)-th oldest.
 */
const secondsUntilRoom = (keyedTimes: Date[], now: number): number => {
  const blockingIndex = keyedTimes.length - MAX_KEYED_INTENTS_PER_WINDOW;
  const blockingTime = keyedTimes[blockingIndex] ?? keyedTimes[0];
  const roomAt = blockingTime.getTime() + KEYED_INTENT_WINDOW_MS;

  return Math.max(1, Math.ceil((roomAt - now) / MS_PER_SECOND));
};

/**
 * The limit check and the insert as one step under the user's advisory lock.
 * The key is looked up again inside it: of N concurrent requests with one key
 * that passed the first lookup together, the first inserts and the rest find
 * its row here.
 */
const insertWithinLimit = (
  {
    userId,
    idempotencyKey,
    eligibility,
  }: {
    userId: string;
    idempotencyKey: string;
    eligibility: Extract<IntentEligibility, { status: "eligible" }>;
  },
  now: number
): Promise<InsertOutcome> =>
  db.transaction(async (transaction): Promise<InsertOutcome> => {
    await lockPaymentIntentsOfUser({ userId }, transaction);

    const existing = await findIntentByKey(
      { userId, idempotencyKey },
      transaction
    );
    if (existing) {
      return { kind: "existing", existing };
    }

    const keyedTimes = await listKeyedIntentTimes(
      { userId, since: new Date(now - KEYED_INTENT_WINDOW_MS) },
      transaction
    );
    if (keyedTimes.length >= MAX_KEYED_INTENTS_PER_WINDOW) {
      return {
        kind: "limited",
        retryAfterSeconds: secondsUntilRoom(keyedTimes, now),
      };
    }

    const isSubscription = eligibility.kind === "subscription";
    const plan = isSubscription ? eligibility.plan : null;
    const intent = await insertPaymentIntent(
      {
        sessionId: generateSessionId(eligibility.kind),
        userId,
        kind: eligibility.kind,
        subscriptionId: plan?.id ?? null,
        currencyCode: eligibility.currencyCode,
        amountMinor: eligibility.amountMinor,
        idempotencyKey,
        expiresAt: new Date(now + PAYMENT_INTENT_TTL_MS),
        metadata: plan
          ? {
              subscriptionCode: plan.code,
              billingPeriod: `${plan.billingPeriodCount} ${plan.billingPeriod}`,
            }
          : null,
      },
      transaction
    );

    return {
      kind: "created",
      created: { intent, plan: plan ? toIntentPlan(plan) : null },
    };
  });

const toView = async (
  found: PaymentIntentWithPlan,
  email: string
): Promise<PaymentIntentView> => ({
  ...found,
  email,
  minorUnits: await getMinorUnits(found.intent.currencyCode),
});

/** Answers a request whose key already has an intent. */
const answerForExisting = async ({
  existing,
  request,
  email,
  now,
}: {
  existing: PaymentIntentWithPlan;
  request: PaymentIntentRequest;
  email: string;
  now: Date;
}): Promise<CreatePaymentIntentResult> => {
  const decision = decideReplay({ existing, request, now });
  const isSubscriptionReplay =
    decision === "replay" && request.kind === "subscription";
  // The account may have become subscribed since the intent was made.
  if (
    isSubscriptionReplay &&
    (await holdsSubscription(existing.intent.userId))
  ) {
    return { status: "already_subscribed" };
  }

  switch (decision) {
    case "mismatch":
      return { status: "idempotency_key_mismatch" };
    case "spent":
      return { status: "idempotency_key_spent" };
    default:
      return {
        status: "ready",
        view: await toView(existing, email),
        isReplay: true,
      };
  }
};

/**
 * Makes the intent a client pays through the CloudPayments widget, once per
 * `Idempotency-Key`. Order: a replay first (before any eligibility check and
 * before the limit, and it does not count toward it); then eligibility, read
 * from the database; then the limit and the insert under one lock. A refusal
 * is a result, never a throw. The amount of a subscription is the catalog
 * price; nothing from the client sets it.
 */
export const createPaymentIntent = async ({
  userId,
  idempotencyKey,
  request,
  isTopupEnabled,
}: CreatePaymentIntentInput): Promise<CreatePaymentIntentResult> => {
  const now = Date.now();
  const user = await getUserById(userId);
  if (!user) {
    throw new Error(`Payment intent requested for a missing account ${userId}`);
  }

  const answerExisting = (
    existing: PaymentIntentWithPlan
  ): Promise<CreatePaymentIntentResult> =>
    answerForExisting({
      existing,
      request,
      email: user.email,
      now: new Date(now),
    });

  const earlier = await findIntentByKey({ userId, idempotencyKey });
  if (earlier) {
    return answerExisting(earlier);
  }

  const eligibility = await checkIntentEligibility({
    user,
    request,
    isTopupEnabled,
  });
  if (eligibility.status !== "eligible") {
    return eligibility;
  }

  try {
    const outcome = await insertWithinLimit(
      { userId, idempotencyKey, eligibility },
      now
    );

    switch (outcome.kind) {
      case "limited":
        return {
          status: "rate_limited",
          retryAfterSeconds: outcome.retryAfterSeconds,
        };
      case "existing":
        return answerExisting(outcome.existing);
      default:
        return {
          status: "ready",
          view: await toView(outcome.created, user.email),
          isReplay: false,
        };
    }
  } catch (error) {
    // Under the lock this should not happen; if a concurrent request with the
    // same key still got in first, this one is its replay, not a failure.
    if (!isUniqueViolation(error)) {
      throw error;
    }
    const winner = await findIntentByKey({ userId, idempotencyKey });
    if (!winner) {
      throw error;
    }

    return answerExisting(winner);
  }
};
