import { and, desc, eq, inArray, lte, type SQL } from "drizzle-orm";
import { majorToMinorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import {
  type PaymentIntent,
  paymentIntent,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import { cancelSubscription } from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsRefundWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { applyPaymentRefund } from "@/server/modules/billing/refund";
import { parseProviderDate } from "@/server/modules/subscription/charge-dates";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { retireReplacedSubscriptions } from "@/server/modules/subscription/queries/retire-replaced-subscriptions";
import { toLogSafePayload } from "@/server/webhooks/cloudpayments/log-safe-payload";
import {
  alertOncePerDay,
  alertPaymentProblem,
} from "@/server/webhooks/cloudpayments/payment-alerts";

import { toNumber, toTransactionId } from "./utils";

const LOG_PREFIX = "[CloudPayments:Refund]";

/**
 * How long after a refund its payment's `pay` notification may still arrive:
 * the provider repeats it for about 48 hours.
 */
const UNKNOWN_PAYMENT_RETRY_MS = 47 * 60 * 60 * 1000;

/**
 * Handle a Refund notification: take the refunded money back off the balance
 * pool the payment was credited to and, when a subscription payment is fully
 * refunded, stop the subscription right away.
 *
 * CloudPayments only accepts `code: 0` for refunds. Unfixable payloads are
 * logged for manual reconciliation and acknowledged; unexpected errors return
 * 13 so the notification is retried (the refund id makes retries idempotent).
 */
export async function handleRefundWebhook(
  payload: CloudPaymentsRefundWebhook
): Promise<Response> {
  const refundTransactionId = toTransactionId(payload.TransactionId);
  const paymentTransactionId = toTransactionId(payload.PaymentTransactionId);
  const amountValue = toNumber(payload.Amount);

  console.log(
    `${LOG_PREFIX} Refund ${refundTransactionId} of payment ${paymentTransactionId}, amount ${payload.Amount}, account ${payload.AccountId}`
  );

  if (!(refundTransactionId && paymentTransactionId) || !amountValue) {
    console.error(
      `${LOG_PREFIX} Malformed refund payload, manual reconciliation required:`,
      JSON.stringify(toLogSafePayload(payload))
    );
    alertPaymentProblem({
      problem: "refund_malformed",
      title: "Возврат не разобран, баланс не уменьшен",
      transactionId: refundTransactionId,
    });
    return Response.json({ code: 0 });
  }

  if (amountValue <= 0) {
    console.error(`${LOG_PREFIX} Non-positive refund amount ${amountValue}`);
    return Response.json({ code: 0 });
  }

  try {
    const [intent] = await db
      .select()
      .from(paymentIntent)
      .where(eq(paymentIntent.externalTransactionId, paymentTransactionId))
      .limit(1);

    if (!intent) {
      return answerUnknownPayment({
        paymentTransactionId,
        refundTransactionId,
        refundDate: payload.DateTime,
      });
    }

    if (payload.AccountId && payload.AccountId !== intent.userId) {
      console.error(
        `${LOG_PREFIX} AccountId ${payload.AccountId} does not match intent owner ${intent.userId} for payment ${paymentTransactionId}. Manual reconciliation required.`
      );
      alertPaymentProblem({
        problem: "refund_account_mismatch",
        title: "Возврат с чужим аккаунтом, баланс не уменьшен",
        transactionId: refundTransactionId,
        userId: intent.userId,
        details: { paymentTransactionId },
      });
      return Response.json({ code: 0 });
    }

    const minorUnits = await getMinorUnits(intent.currencyCode);
    const refundAmount = majorToMinorUnits(amountValue, minorUnits);

    const result = await applyPaymentRefund({
      intent,
      paymentTransactionId,
      refundTransactionId,
      refundAmount,
    });

    if (result.status === "currency_mismatch") {
      console.error(
        `${LOG_PREFIX} Payment currency ${intent.currencyCode} differs from balance currency ${result.balanceCurrencyCode} for user ${intent.userId}. Manual reconciliation required.`
      );
      alertPaymentProblem({
        problem: "refund_currency_mismatch",
        title: "Возврат в другой валюте, баланс не уменьшен",
        transactionId: refundTransactionId,
        userId: intent.userId,
        details: { paymentTransactionId },
      });
      return Response.json({ code: 0 });
    }

    if (result.status === "duplicate") {
      console.log(
        `${LOG_PREFIX} Refund ${refundTransactionId} already applied. Skipping balance debit.`
      );
    } else {
      console.log(
        `${LOG_PREFIX} Debited ${result.debitAmount} of ${refundAmount} (minor) from ${result.pool} pool of user ${intent.userId}; balances now subscription=${result.subscriptionBalanceAfter}, topup=${result.topupBalanceAfter}`
      );
    }

    if (result.status === "applied" && result.isPoolReplaced) {
      console.warn(
        `${LOG_PREFIX} The pool was filled again after payment ${paymentTransactionId}; nothing debited`
      );
      alertPaymentProblem({
        problem: "refund_of_older_payment",
        title:
          "Возврат старого платежа: баланс нового периода не тронут, проверьте вручную",
        transactionId: refundTransactionId,
        userId: intent.userId,
        details: { paymentTransactionId },
      });
    }

    // Runs on duplicates too, so a retry finishes a close that failed midway.
    // A charge that was never credited takes no plan back with it.
    const isPlanTakenBack =
      intent.kind === "subscription" &&
      result.isFullyRefunded &&
      !intent.metadata?.isNotCredited;

    if (isPlanTakenBack) {
      await closeRefundedSubscription(intent);
    }

    return Response.json({ code: 0 });
  } catch (error) {
    console.error(
      `${LOG_PREFIX} Error processing refund ${refundTransactionId} of payment ${paymentTransactionId}:`,
      error
    );
    return Response.json({ code: 13 });
  }
}

/**
 * A refund of a payment that is not recorded. Its `pay` may have been answered
 * with 13 and still be on the way: acknowledging now would let that retry
 * credit returned money, so a recent refund is asked for again. An old one is
 * acknowledged for a person to check.
 */
function answerUnknownPayment({
  paymentTransactionId,
  refundTransactionId,
  refundDate,
}: {
  paymentTransactionId: string;
  refundTransactionId: string;
  refundDate: string | undefined;
}): Response {
  const now = new Date();
  const refundedAt = parseProviderDate(refundDate, now);
  const details = `payment ${paymentTransactionId} (refund ${refundTransactionId})`;

  if (
    refundedAt &&
    now.getTime() - refundedAt.getTime() < UNKNOWN_PAYMENT_RETRY_MS
  ) {
    console.warn(
      `${LOG_PREFIX} No payment intent yet for ${details}. Asking for the refund again.`
    );
    return alertOncePerDay(Response.json({ code: 13 }));
  }

  console.error(
    `${LOG_PREFIX} CRITICAL no payment intent for ${details}. Manual reconciliation required.`
  );
  alertPaymentProblem({
    problem: "refund_without_payment",
    title:
      "Возврат платежа, которого у нас нет. Скорее всего, он не был зачислен: списывайте баланс, только если видите зачисление",
    transactionId: refundTransactionId,
    details: { paymentTransactionId },
  });
  return Response.json({ code: 0 });
}

/**
 * The row the refunded payment paid for. A resume puts a new recurrent on the
 * same row, so when no row holds the payment's recurrent any more it is the
 * live row of the same plan that was bought before the payment was recorded.
 */
async function findRefundedRow(
  intent: PaymentIntent,
  subscriptionMatch: SQL
): Promise<UserSubscription | null> {
  const findRow = async (
    condition: SQL | undefined
  ): Promise<UserSubscription | null> => {
    const [row] = await db
      .select()
      .from(userSubscription)
      .where(and(eq(userSubscription.userId, intent.userId), condition))
      .orderBy(
        desc(eq(userSubscription.status, "active")),
        desc(userSubscription.createdAt)
      )
      .limit(1);

    return row ?? null;
  };

  const matched = await findRow(subscriptionMatch);

  if (!intent.externalSubscriptionId) {
    // Matched by the plan alone, only the `active` row is surely the paid one.
    return matched?.status === "active" ? matched : null;
  }

  if (matched || !intent.subscriptionId) {
    return matched;
  }

  return await findRow(
    and(
      eq(userSubscription.subscriptionId, intent.subscriptionId),
      inArray(userSubscription.status, ["active", "past_due"]),
      lte(userSubscription.createdAt, intent.updatedAt)
    )
  );
}

/**
 * Stop the subscription a fully refunded payment belongs to: cancel the
 * CloudPayments recurrent (so it is never charged again) and end access now
 * rather than at period end. The plans it had replaced, whose recurrents are
 * not stopped yet, are handed to the cron, also when its own row is already
 * closed.
 */
async function closeRefundedSubscription(intent: PaymentIntent): Promise<void> {
  const subscriptionMatch = intent.externalSubscriptionId
    ? eq(userSubscription.externalSubscriptionId, intent.externalSubscriptionId)
    : intent.subscriptionId
      ? eq(userSubscription.subscriptionId, intent.subscriptionId)
      : undefined;

  if (!subscriptionMatch) {
    console.error(
      `${LOG_PREFIX} Payment intent ${intent.id} has no subscription reference; cancel the subscription of user ${intent.userId} manually.`
    );
    alertPaymentProblem({
      problem: "refund_subscription_unknown",
      title: "Деньги за подписку возвращены, а подписка не отключена",
      userId: intent.userId,
      details: { paymentIntentId: intent.id },
    });
    return;
  }

  const refunded = await findRefundedRow(intent, subscriptionMatch);

  if (!refunded) {
    console.log(
      `${LOG_PREFIX} No subscription to close for user ${intent.userId}`
    );
    return;
  }

  const isLive = refunded.status === "active" || refunded.status === "past_due";

  if (isLive && refunded.externalSubscriptionId) {
    await cancelRecurrent(refunded.externalSubscriptionId);
  }

  const now = new Date();

  // One transaction, so a retry finds either both done or neither.
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId: intent.userId }, tx);

    await retireReplacedSubscriptions(
      {
        userId: intent.userId,
        exceptRowId: refunded.id,
        boughtUntil: refunded.createdAt,
        now,
      },
      tx
    );

    if (!isLive) {
      return;
    }

    await tx
      .update(userSubscription)
      .set({
        status: "cancelled",
        cancelAtPeriodEnd: true,
        cancelledAt: now,
        currentPeriodEnd: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(userSubscription.id, refunded.id),
          inArray(userSubscription.status, ["active", "past_due"])
        )
      );
  });

  console.log(
    `${LOG_PREFIX} Subscription ${refunded.id} of user ${intent.userId} closed after full refund`
  );
}

/**
 * Cancel the CloudPayments recurrent. A refusal must not block the DB update, so
 * it is logged loudly for a manual cancel in the back office instead. A call
 * that got no answer (a time limit, a lost connection, a provider error) is
 * thrown: nobody knows whether the card will be charged again. The handler then
 * answers 13 and the notification comes again, so the cancel is retried while
 * the row is still active.
 */
async function cancelRecurrent(externalSubscriptionId: string): Promise<void> {
  const response = await cancelSubscription(externalSubscriptionId);

  if (!response.Success) {
    console.error(
      `${LOG_PREFIX} CloudPayments refused to cancel recurrent ${externalSubscriptionId}: ${response.Message}. Cancel it manually in the back office.`
    );
    alertPaymentProblem({
      problem: "recurrent_not_cancelled",
      title:
        "Автосписание не отменилось после возврата: отмените его в CloudPayments",
      recurrentId: externalSubscriptionId,
    });
  }
}
