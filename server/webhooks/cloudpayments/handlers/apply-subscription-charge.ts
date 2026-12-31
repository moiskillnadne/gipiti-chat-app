import { and, desc, eq } from "drizzle-orm";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  paymentIntent,
  transaction,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import { resetSubscriptionPool } from "@/server/modules/billing/balance";
import {
  calculateNextBillingDate,
  calculatePeriodEnd,
} from "@/server/modules/subscription/billing-periods";
import { isChargeApplied } from "@/server/modules/subscription/charge-dates";
import { closeOtherSubscriptions } from "@/server/modules/subscription/queries/close-other-subscriptions";
import { hasNewerActiveSubscription } from "@/server/modules/subscription/queries/has-newer-active-subscription";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { isAccountDeleted } from "@/server/modules/users/queries/is-account-deleted";

import {
  recordSubscriptionIntent,
  type SubscriptionPayment,
} from "./record-subscription-intent";

export type SubscriptionCharge = SubscriptionPayment & {
  cardToken: string | null;
  cardMask: string | null;
  /** When the card was charged; null when the notification does not say. */
  chargedAt: Date | null;
};

export type ChargeOutcome =
  /** This transaction was applied before. */
  | "duplicate"
  /** The period and the pool are updated. */
  | "applied"
  /** `recurrent` applied this charge first: only the intent and card are stored. */
  | "already_applied"
  /** A closed row was charged and the user has nothing newer: active again. */
  | "reopened"
  /** A newer plan exists: nothing is credited, a person has to refund. */
  | "superseded"
  /** The account was deleted: nothing is credited, a person has to refund. */
  | "account_deleted";

export type ChargeResult = {
  outcome: ChargeOutcome;
  /**
   * The row was closed, the user had cancelled it or the account was deleted:
   * its recurrent is still alive and must be stopped.
   */
  shouldStopRecurrent: boolean;
};

const isClosed = (row: UserSubscription): boolean =>
  row.status === "cancelled" || row.status === "expired";

/** Whether the row's recurrent should no longer exist. */
export const isUnwanted = (row: UserSubscription | null): boolean =>
  row !== null && (isClosed(row) || row.cancelAtPeriodEnd);

const findRow = async (
  externalSubscriptionId: string | null,
  executor: DatabaseExecutor
): Promise<UserSubscription | null> => {
  if (!externalSubscriptionId) {
    return null;
  }

  const [row] = await executor
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.externalSubscriptionId, externalSubscriptionId))
    .orderBy(desc(eq(userSubscription.status, "active")))
    .limit(1);

  return row ?? null;
};

const periodFrom = (
  start: Date,
  { plan }: SubscriptionCharge
): { periodEnd: Date; nextBilling: Date } => ({
  periodEnd: calculatePeriodEnd(
    start,
    plan.billingPeriod,
    plan.billingPeriodCount
  ),
  nextBilling: calculateNextBillingDate(
    start,
    plan.billingPeriod,
    plan.billingPeriodCount
  ),
});

/**
 * A `recurrent` applies a charge within its retries of it, and the next charge
 * is at least a day away.
 */
const SAME_CHARGE_MS = 23 * 60 * 60 * 1000;

/**
 * The pool reset `recurrent` made for this charge, so that a refund of the
 * payment can tell the pool came from it (its ledger row names the recurrent,
 * not the transaction).
 */
const findRecurrentResetId = async (
  charge: SubscriptionCharge,
  executor: DatabaseExecutor
): Promise<string | undefined> => {
  const { externalSubscriptionId, chargedAt } = charge;
  if (!(externalSubscriptionId && chargedAt)) {
    return;
  }

  const [reset] = await executor
    .select({ id: transaction.id, createdAt: transaction.createdAt })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, charge.userId),
        eq(transaction.type, "subscription_renewal"),
        eq(transaction.referenceId, externalSubscriptionId)
      )
    )
    .orderBy(desc(transaction.createdAt))
    .limit(1);

  const isForThisCharge =
    reset !== undefined &&
    reset.createdAt.getTime() - chargedAt.getTime() < SAME_CHARGE_MS;

  return isForThisCharge ? reset.id : undefined;
};

/** Extend the row of this recurrent and make it the only `active` one. */
const extendRow = async (
  row: UserSubscription,
  charge: SubscriptionCharge,
  now: Date,
  executor: DatabaseExecutor
): Promise<void> => {
  const periodStart = row.currentPeriodEnd > now ? row.currentPeriodEnd : now;
  const { periodEnd, nextBilling } = periodFrom(periodStart, charge);
  const wasClosed = isClosed(row);

  // First: only one `active` row can exist.
  await closeOtherSubscriptions(
    {
      userId: charge.userId,
      keepRowId: row.id,
      keepExternalId: charge.externalSubscriptionId,
      now,
    },
    executor
  );

  await executor
    .update(userSubscription)
    .set({
      subscriptionId: charge.plan.id,
      currencyCode: charge.currencyCode,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      nextBillingDate: nextBilling,
      status: "active",
      // A row we closed gets what was paid for, and ends with that period.
      // Otherwise the flags stay as they are: a late or repeated `pay` must
      // not undo a cancel the user made meanwhile.
      ...(wasClosed
        ? { cancelAtPeriodEnd: true, cancelledAt: row.cancelledAt ?? now }
        : {}),
      cardToken: charge.cardToken ?? row.cardToken,
      cardMask: charge.cardMask ?? row.cardMask,
      lastPaymentDate: charge.chargedAt ?? now,
      lastPaymentAmount: charge.amountMinor,
      updatedAt: now,
    })
    .where(eq(userSubscription.id, row.id));
};

const insertRow = async (
  charge: SubscriptionCharge,
  status: "active" | "past_due",
  now: Date,
  executor: DatabaseExecutor
): Promise<void> => {
  const boughtAt = charge.chargedAt ?? now;
  const { periodEnd, nextBilling } = periodFrom(now, charge);

  await executor.insert(userSubscription).values({
    userId: charge.userId,
    subscriptionId: charge.plan.id,
    currencyCode: charge.currencyCode,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    nextBillingDate: nextBilling,
    status,
    externalSubscriptionId: charge.externalSubscriptionId,
    cardToken: charge.cardToken,
    cardMask: charge.cardMask,
    lastPaymentDate: boughtAt,
    lastPaymentAmount: charge.amountMinor,
    cancelAtPeriodEnd: false,
    cancelledAt: null,
    // When the plan was bought, not when the notification got through.
    createdAt: boughtAt,
  });
};

const creditPool = async (
  charge: SubscriptionCharge,
  executor: DatabaseExecutor
): Promise<void> => {
  await resetSubscriptionPool(
    {
      userId: charge.userId,
      amount: charge.amountMinor,
      currencyCode: charge.currencyCode,
      type: "subscription_purchase",
      referenceId: charge.transactionId ?? undefined,
      metadata: {
        subscriptionCode: charge.plan.code,
        subscriptionId: charge.plan.id,
      },
    },
    executor
  );
};

/** What the charge does to the subscription rows and the pool. */
const applyToSubscription = async (
  charge: SubscriptionCharge,
  { isDeleted, now }: { isDeleted: boolean; now: Date },
  executor: DatabaseExecutor
): Promise<ChargeResult> => {
  const row = await findRow(charge.externalSubscriptionId, executor);

  if (row && isChargeApplied(row, charge.chargedAt, now)) {
    await executor
      .update(userSubscription)
      .set({
        // A deleted account keeps no card.
        ...(isDeleted
          ? {}
          : {
              cardToken: charge.cardToken ?? row.cardToken,
              cardMask: charge.cardMask ?? row.cardMask,
            }),
        lastPaymentAmount: charge.amountMinor,
        updatedAt: now,
      })
      .where(eq(userSubscription.id, row.id));

    return {
      outcome: "already_applied",
      shouldStopRecurrent: isDeleted || isUnwanted(row),
    };
  }

  // After the check above: a charge `recurrent` credited before the deletion
  // was paid by a live account.
  if (isDeleted) {
    return { outcome: "account_deleted", shouldStopRecurrent: true };
  }

  const isSuperseded = await hasNewerActiveSubscription(
    {
      userId: charge.userId,
      boughtAt: row?.createdAt ?? charge.chargedAt ?? now,
      exceptRowId: row?.id,
    },
    executor
  );

  if (isSuperseded) {
    // A purchase whose notification is this late: keep its recurrent on record
    // so that the cron stops it.
    if (!row && charge.externalSubscriptionId) {
      await insertRow(charge, "past_due", now, executor);
    }

    return { outcome: "superseded", shouldStopRecurrent: isUnwanted(row) };
  }

  if (row) {
    await extendRow(row, charge, now, executor);
  } else {
    await closeOtherSubscriptions(
      {
        userId: charge.userId,
        keepExternalId: charge.externalSubscriptionId,
        now,
      },
      executor
    );
    await insertRow(charge, "active", now, executor);
  }

  await creditPool(charge, executor);

  return {
    outcome: row && isClosed(row) ? "reopened" : "applied",
    shouldStopRecurrent: isUnwanted(row),
  };
};

/**
 * Apply one subscription charge: the row, the other rows, the pool and the
 * payment intent in one transaction under the user's lock. A failure anywhere
 * leaves nothing behind, so the provider's retry starts from a clean state.
 */
export const applySubscriptionCharge = async (
  charge: SubscriptionCharge,
  now: Date = new Date()
): Promise<ChargeResult> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId: charge.userId }, tx);

    // The deletion holds the same lock, so it is either done or not started.
    const isDeleted = await isAccountDeleted(charge.userId, tx);

    // Read under the lock: a parallel delivery has committed by now.
    const [transactionIntent] =
      charge.transactionId === null
        ? []
        : await tx
            .select()
            .from(paymentIntent)
            .where(
              eq(paymentIntent.externalTransactionId, charge.transactionId)
            )
            .limit(1);

    if (transactionIntent?.status === "succeeded") {
      const row = await findRow(charge.externalSubscriptionId, tx);
      return {
        outcome: "duplicate",
        shouldStopRecurrent: isDeleted || isUnwanted(row),
      };
    }

    const result = await applyToSubscription(charge, { isDeleted, now }, tx);

    await recordSubscriptionIntent(
      {
        payment: charge,
        transactionIntent: transactionIntent ?? null,
        isCredited: !(
          result.outcome === "superseded" ||
          result.outcome === "account_deleted"
        ),
        poolResetId:
          result.outcome === "already_applied"
            ? await findRecurrentResetId(charge, tx)
            : undefined,
        now,
      },
      tx
    );

    return result;
  });
