import { and, desc, eq } from "drizzle-orm";
import { majorToMinorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import {
  type PaymentIntent,
  paymentIntent,
  type Subscription,
  subscription,
  type UserSubscription,
  user,
  userSubscription,
} from "@/server/db/schema";
import type { CloudPaymentsPayWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import {
  creditTopupForIntent,
  ensureBalance,
} from "@/server/modules/billing/balance";
import {
  getSubscriptionByCode,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { isSubscriptionPurchaseAllowed } from "@/server/modules/billing/tester-plans";
import { parseProviderDate } from "@/server/modules/subscription/charge-dates";
import { findDiscountedCharge } from "@/server/modules/subscription/discount/find-discount";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";
import { isAccountDeleted } from "@/server/modules/users/queries/is-account-deleted";
import { toLogSafeError } from "@/server/webhooks/cloudpayments/log-safe-error";
import {
  toLogSafePayload,
  toLogSafePresence,
} from "@/server/webhooks/cloudpayments/log-safe-payload";
import { toLogSafeUserSubscription } from "@/server/webhooks/cloudpayments/log-safe-rows";
import { alertPaymentProblem } from "@/server/webhooks/cloudpayments/payment-alerts";
import {
  alertSecondTopupPayment,
  alertSecondTopupPaymentById,
} from "@/server/webhooks/cloudpayments/second-topup-payment";

import {
  alertExtraDiscountCharge,
  applySubscriptionCharge,
  isUnwanted,
} from "./apply-subscription-charge";
import { recordUncreditedPayment } from "./record-uncredited-payment";
import {
  findTopupIntent,
  parseWebhookData,
  type TopupWebhookData,
  toNumber,
  toTransactionId,
} from "./utils";

const RUB_MINOR_UNITS = 2;

/**
 * Methods not yet proven to create a recurrent. A card charge is left out: its
 * handling does not change.
 */
const UNPROVEN_RECURRENT_METHODS: ReadonlySet<string> = new Set([
  "Sbp",
  "TinkoffPay",
  "T-Pay",
]);

export async function handlePayWebhook(
  payload: CloudPaymentsPayWebhook
): Promise<Response> {
  const {
    AccountId,
    Token,
    SubscriptionId,
    Amount,
    Currency,
    Data,
    CardLastFour,
    CardType,
    TransactionId,
    DateTime,
  } = payload;

  // Never the raw payload: it carries the recurrent card token, the payer's
  // email, card digits and IP address.
  console.log(
    "[CloudPayments:Pay] Payload: ",
    JSON.stringify(
      { ...toLogSafePayload(payload), ...toLogSafePresence(payload) },
      null,
      2
    )
  );

  if (!AccountId) {
    console.error("[CloudPayments:Pay] Pay webhook missing AccountId");
    return Response.json({ code: 13 });
  }

  const normalizedCurrency = (Currency || "RUB").toUpperCase();
  const amountValue = toNumber(Amount);
  const transactionId = toTransactionId(TransactionId);

  let planName: string | null = null;
  let sessionId: string | null = null;

  const data = parseWebhookData<TopupWebhookData>(Data);

  if (data?.planName) {
    planName = data.planName;
  }

  if (data?.sessionId) {
    sessionId = data.sessionId;
  }

  // One-time top-up: credit the persistent top-up pool and never touch the
  // subscription. Must run before any plan/subscription resolution.
  const topupIntent = sessionId
    ? await findTopupIntent(sessionId, AccountId)
    : null;

  if (data?.kind === "topup" || topupIntent !== null) {
    return handlePayTopup({
      intent: topupIntent,
      amountValue,
      normalizedCurrency,
      transactionId,
    });
  }

  const existingSubscription = SubscriptionId
    ? await findByExternalId(SubscriptionId)
    : null;

  console.log(
    "[CloudPayments:Pay] User Subscription by External Subscription ID: ",
    JSON.stringify(toLogSafeUserSubscription(existingSubscription), null, 2)
  );

  // Resolve the subscription code. The catalog Subscription is the source of
  // truth for period math and pricing.
  let sub: Subscription | null = null;

  if (planName) {
    sub = await getSubscriptionByCode(planName);
  }

  if (!sub && existingSubscription) {
    const [catalog] = await db
      .select()
      .from(subscription)
      .where(eq(subscription.id, existingSubscription.subscriptionId))
      .limit(1);

    if (catalog) {
      sub = catalog;
      planName = catalog.code;
    }
  }

  if (!(planName && sub)) {
    console.error(
      "[CloudPayments:Pay] Could not resolve subscription from webhook data"
    );
    return Response.json({ code: 13 });
  }

  console.log("[CloudPayments:Pay] Plan Name: ", planName);

  if (amountValue === null) {
    console.error(`[CloudPayments:Pay] Amount is not a number: ${Amount}`);
    return Response.json({ code: 13 });
  }

  if (normalizedCurrency !== "RUB") {
    console.error(
      `[CloudPayments:Pay] Currency is not RUB: ${normalizedCurrency}`
    );
    return Response.json({ code: 13 });
  }

  // The user's balance currency drives pricing; new users default to RUB.
  const balanceSummary = await ensureBalance(AccountId);
  const price = await priceForCurrency(sub.id, balanceSummary.currencyCode);

  if (price == null) {
    console.error(
      `[CloudPayments:Pay] No ${balanceSummary.currencyCode} price for subscription ${planName}`
    );
    return Response.json({ code: 13 });
  }

  // CloudPayments Amount arrives in MAJOR RUB units; compare against minor-unit
  // catalog price.
  const amountMinor = majorToMinorUnits(amountValue, RUB_MINOR_UNITS);

  // What goes on the balance: the catalog price, whatever the card paid.
  let creditedMinor = price;

  try {
    if (amountMinor !== price) {
      const discounted = await findDiscountedCharge({
        userId: AccountId,
        externalSubscriptionId: SubscriptionId,
        amountMinor,
      });

      if (discounted?.row.currencyCode === balanceSummary.currencyCode) {
        sub = discounted.plan;
        planName = sub.code;
        creditedMinor = discounted.fullPriceMinor;
        // A repeat of a charge applied before the row moved to another
        // recurrent goes on to the check of its transaction below.
      } else if (!(await isAppliedPayment(AccountId, transactionId))) {
        console.error(
          `[CloudPayments:Pay] Amount mismatch for plan ${planName}. Expected ${price}, Received ${amountMinor}`
        );
        return Response.json({ code: 13 });
      }
    }

    const existingTransactionIntent =
      transactionId === null
        ? []
        : await db
            .select()
            .from(paymentIntent)
            .where(eq(paymentIntent.externalTransactionId, transactionId))
            .limit(1);

    const isTransactionAlreadySucceeded =
      existingTransactionIntent.length > 0 &&
      existingTransactionIntent[0].status === "succeeded";

    if (isTransactionAlreadySucceeded) {
      console.log(
        `[CloudPayments:Pay] Transaction ${transactionId} was already marked succeeded. Skipping.`
      );
      const isDeleted = await isAccountDeleted(AccountId, db);
      // The first delivery may have committed and then lost its alert.
      if (isDeleted && existingTransactionIntent[0].metadata?.isNotCredited) {
        alertDeletedAccountCharge({
          userId: AccountId,
          transactionId,
          recurrentId: SubscriptionId,
        });
      }
      // The first delivery may have failed to stop it, or the user cancelled
      // since.
      if (SubscriptionId && (isDeleted || isUnwanted(existingSubscription))) {
        await stopUnwantedRecurrent(SubscriptionId, AccountId);
      }
      return Response.json({ code: 0 });
    }

    const users = await db
      .select()
      .from(user)
      .where(eq(user.id, AccountId))
      .limit(1);

    if (users.length === 0) {
      console.error(`[CloudPayments:Pay] User not found: ${AccountId}`);
      return Response.json({ code: 13 });
    }

    // Should be unreachable — the check webhook declines tester-only plans
    // for non-testers before money moves. Never activate; acknowledge with
    // code 0 to stop retry storms and reconcile manually from logs.
    // A deleted account is no tester any more: its charge goes on to
    // `applySubscriptionCharge`, which reports it and stops the recurrent.
    if (
      !(
        users[0].deletedAt ||
        isSubscriptionPurchaseAllowed({
          code: sub.code,
          isTester: users[0].isTester,
        })
      )
    ) {
      await recordUncreditedPayment({
        userId: AccountId,
        kind: "subscription",
        subscriptionId: sub.id,
        amountMinor,
        transactionId,
      });
      console.error(
        `[CloudPayments:Pay] CRITICAL tester-only plan ${planName} paid by non-tester ${AccountId} (transaction ${transactionId}). Subscription not activated. Manual reconciliation required.`
      );
      alertPaymentProblem({
        problem: "tester_plan",
        title: "Оплачен тестовый тариф, подписка не включена",
        transactionId,
        userId: AccountId,
      });
      return Response.json({ code: 0 });
    }

    const cardMask = CardLastFour
      ? `${CardType ?? "Card"} ****${CardLastFour}`
      : null;
    const now = new Date();

    const { outcome, shouldStopRecurrent, isBeyondDiscount } =
      await applySubscriptionCharge(
        {
          userId: AccountId,
          plan: sub,
          currencyCode: balanceSummary.currencyCode,
          // The catalog price or the discounted one, checked above.
          amountMinor,
          creditedMinor,
          transactionId,
          sessionId,
          externalSubscriptionId: SubscriptionId ?? null,
          cardToken: Token ?? null,
          cardMask,
          chargedAt: parseProviderDate(DateTime, now),
        },
        now
      );

    console.log(
      `[CloudPayments:Pay] Transaction ${transactionId} of user ${AccountId}: ${outcome}`
    );

    // Paid and credited, but nothing will charge the next period.
    if (
      outcome === "applied" &&
      !SubscriptionId &&
      UNPROVEN_RECURRENT_METHODS.has(payload.PaymentMethod ?? "")
    ) {
      console.error(
        `[CloudPayments:Pay] CRITICAL subscription paid without a recurrent (transaction ${transactionId}, user ${AccountId}). It will not renew.`
      );
      alertPaymentProblem({
        problem: "subscription_without_recurrent",
        title: "Подписка оплачена, но автосписание не создано",
        transactionId,
        userId: AccountId,
      });
    }

    if (isBeyondDiscount) {
      alertExtraDiscountCharge({
        userId: AccountId,
        transactionId,
        recurrentId: SubscriptionId,
      });
    }

    if (outcome === "superseded") {
      console.error(
        `[CloudPayments:Pay] CRITICAL charge of a replaced plan ${planName} (transaction ${transactionId}, user ${AccountId}). Nothing credited. Refund it manually.`
      );
      alertPaymentProblem({
        problem: "replaced_plan_charged",
        title: "Списание по старой подписке не зачислено: верните деньги",
        transactionId,
        recurrentId: SubscriptionId,
        userId: AccountId,
      });
    }

    if (outcome === "account_deleted") {
      alertDeletedAccountCharge({
        userId: AccountId,
        transactionId,
        recurrentId: SubscriptionId,
      });
    }

    if (SubscriptionId && shouldStopRecurrent) {
      await stopUnwantedRecurrent(SubscriptionId, AccountId);
    }

    return Response.json({ code: 0 });
  } catch (error) {
    // A failed query's message lists its bound values, the card token among
    // them, so the error is never logged as it is.
    console.error(
      "[CloudPayments:Pay] Error processing pay webhook:",
      toLogSafeError(error)
    );
    return Response.json({ code: 13 });
  }
}

/** Whether this transaction of this account is already on record as paid. */
const isAppliedPayment = async (
  userId: string,
  transactionId: string | null
): Promise<boolean> => {
  if (transactionId === null) {
    return false;
  }

  const [intent] = await db
    .select({ id: paymentIntent.id })
    .from(paymentIntent)
    .where(
      and(
        eq(paymentIntent.externalTransactionId, transactionId),
        eq(paymentIntent.userId, userId),
        eq(paymentIntent.status, "succeeded")
      )
    )
    .limit(1);

  return intent !== undefined;
};

const findByExternalId = async (
  externalSubscriptionId: string
): Promise<UserSubscription | null> => {
  const [row] = await db
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.externalSubscriptionId, externalSubscriptionId))
    .orderBy(desc(eq(userSubscription.status, "active")))
    .limit(1);

  return row ?? null;
};

/** The money of a deleted account was taken: only a person can give it back. */
const alertDeletedAccountCharge = ({
  userId,
  transactionId,
  recurrentId,
}: {
  userId: string;
  transactionId: string | null;
  recurrentId?: string;
}): void => {
  console.error(
    `[CloudPayments:Pay] CRITICAL charge of the deleted account ${userId} (transaction ${transactionId}). Nothing credited. Refund it manually.`
  );
  alertPaymentProblem({
    problem: "deleted_account_charged",
    title: "Оплата удалённого аккаунта не зачислена: верните деньги",
    transactionId,
    recurrentId,
    userId,
  });
};

/**
 * A closed or cancelled subscription was charged, so its recurrent is still
 * alive. Stop it; a failure is logged for a person and does not fail the
 * notification.
 */
const stopUnwantedRecurrent = async (
  externalSubscriptionId: string,
  userId: string
): Promise<void> => {
  const provider = await stopProviderCharges(externalSubscriptionId);

  if (provider.kind !== "stopped") {
    console.error(
      `[CloudPayments:Pay] CRITICAL could not stop the recurrent ${externalSubscriptionId} of a closed or cancelled subscription (user ${userId}): ${provider.kind}. Cancel it in the back office.`
    );
    alertPaymentProblem({
      problem: "recurrent_not_cancelled",
      title:
        "Автосписание закрытой подписки не отключилось: отмените его в CloudPayments",
      recurrentId: externalSubscriptionId,
      userId,
    });
  }
};

async function handlePayTopup({
  intent,
  amountValue,
  normalizedCurrency,
  transactionId,
}: {
  intent: PaymentIntent | null;
  amountValue: number | null;
  normalizedCurrency: string;
  transactionId: string | null;
}): Promise<Response> {
  if (!intent) {
    // Code 13 makes CloudPayments retry the notification — recovers from
    // transient DB lag; permanent mismatches surface in logs.
    console.error(
      "[CloudPayments:Pay][Topup] No top-up intent found for webhook session"
    );
    return Response.json({ code: 13 });
  }

  try {
    // Cheap idempotency pre-checks; the real race-proof guarantee is the
    // conditional claim inside creditTopupForIntent.
    if (transactionId !== null) {
      const [existing] = await db
        .select({
          status: paymentIntent.status,
          metadata: paymentIntent.metadata,
        })
        .from(paymentIntent)
        .where(eq(paymentIntent.externalTransactionId, transactionId))
        .limit(1);

      if (existing?.status === "succeeded") {
        console.log(
          `[CloudPayments:Pay][Topup] Transaction ${transactionId} already succeeded. Skipping.`
        );
        // The first delivery may have committed and then lost its alert.
        if (
          existing.metadata?.isNotCredited &&
          (await isAccountDeleted(intent.userId, db))
        ) {
          alertDeletedAccountCharge({ userId: intent.userId, transactionId });
        }
        return Response.json({ code: 0 });
      }
    }

    // Kept for its refund; only a charge in RUB with a readable amount can be.
    const recordSecondPayment = async (): Promise<void> => {
      if (normalizedCurrency !== "RUB" || amountValue === null) {
        return;
      }
      await recordUncreditedPayment({
        userId: intent.userId,
        kind: "topup",
        amountMinor: majorToMinorUnits(amountValue, RUB_MINOR_UNITS),
        transactionId,
      });
    };

    if (intent.status === "succeeded") {
      if (alertSecondTopupPayment(intent, transactionId)) {
        await recordSecondPayment();
      }
      console.log(
        `[CloudPayments:Pay][Topup] Intent ${intent.sessionId} already succeeded. Skipping.`
      );
      return Response.json({ code: 0 });
    }

    if (normalizedCurrency !== "RUB") {
      console.error(
        `[CloudPayments:Pay][Topup] Currency is not RUB: ${normalizedCurrency}`
      );
      return Response.json({ code: 13 });
    }

    if (amountValue === null) {
      console.error("[CloudPayments:Pay][Topup] Amount is not a number");
      return Response.json({ code: 13 });
    }

    const amountMinor = majorToMinorUnits(amountValue, RUB_MINOR_UNITS);

    if (amountMinor !== intent.amount) {
      // Should be unreachable — the check webhook rejects mismatches before
      // money moves. Never credit an unvalidated amount; acknowledge with
      // code 0 to stop retry storms and reconcile manually from logs.
      await recordUncreditedPayment({
        userId: intent.userId,
        kind: "topup",
        amountMinor,
        transactionId,
      });
      console.error(
        `[CloudPayments:Pay][Topup] CRITICAL amount mismatch for intent ${intent.sessionId}. Expected ${intent.amount}, charged ${amountMinor}. Manual reconciliation required.`
      );
      alertPaymentProblem({
        problem: "topup_amount_mismatch",
        title: "Сумма пополнения не совпала, деньги не зачислены",
        transactionId,
        userId: intent.userId,
        details: { expectedMinor: intent.amount, chargedMinor: amountMinor },
      });
      await db
        .update(paymentIntent)
        .set({
          failureReason: `Amount mismatch: charged ${amountMinor}, expected ${intent.amount}`,
          updatedAt: new Date(),
        })
        .where(eq(paymentIntent.id, intent.id));
      return Response.json({ code: 0 });
    }

    const result = await creditTopupForIntent({
      intent,
      externalTransactionId: transactionId,
    });

    if (result === "account_deleted") {
      alertDeletedAccountCharge({ userId: intent.userId, transactionId });
      return Response.json({ code: 0 });
    }

    if (result === null) {
      if (await alertSecondTopupPaymentById(intent.id, transactionId)) {
        await recordSecondPayment();
      }
      console.log(
        `[CloudPayments:Pay][Topup] Intent ${intent.sessionId} was credited by a concurrent delivery. Skipping.`
      );
      return Response.json({ code: 0 });
    }

    console.log(
      `[CloudPayments:Pay][Topup] Credited ${result.amount} (minor) to user ${intent.userId}; top-up pool now ${result.topupBalanceAfter}`
    );
    return Response.json({ code: 0 });
  } catch (error) {
    console.error(
      "[CloudPayments:Pay][Topup] Error processing top-up webhook:",
      error
    );
    return Response.json({ code: 13 });
  }
}
