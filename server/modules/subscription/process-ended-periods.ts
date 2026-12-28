import { and, eq, isNull, lte } from "drizzle-orm";
import type { BillingPeriod } from "@/lib/subscription/subscription-tiers";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  subscription,
  type UserSubscription,
  user,
  userSubscription,
} from "@/server/db/schema";
import { resetSubscriptionPool } from "@/server/modules/billing/balance";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";
import {
  calculateNextBillingDate,
  calculatePeriodEnd,
} from "@/server/modules/subscription/billing-periods";
import { decidePeriodEndAction } from "@/server/modules/subscription/period-end-action";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";

const LOG_PREFIX = "[Cron:ResetQuotas]";

type BillingCycle = {
  billingPeriod: BillingPeriod;
  billingPeriodCount: number;
};

type DueSubscription = BillingCycle & {
  sub: UserSubscription;
  isTester: boolean;
};

type RowOutcome =
  | "renewed"
  /** Renewed, but the plan has no price, so the pool was not reset. */
  | "renewed_without_price"
  | "expired"
  /** Changed by someone else since the list was read. */
  | "skipped";

export type EndedPeriodsResult = {
  renewed: number;
  expired: number;
  balancesReset: number;
  /**
   * Rows left as they were, which the next run picks up again, and renewals
   * of a plan with no price.
   */
  failedCount: number;
};

/**
 * Active subscriptions whose period has ended and that are NOT backed by a
 * CloudPayments recurring subscription (externalSubscriptionId IS NULL).
 * CloudPayments-recurring subs are renewed by the webhooks instead. The
 * owner's tester flag is read from the DB: only testers are renewed here.
 */
const dueCondition = (now: Date) =>
  and(
    eq(userSubscription.status, "active"),
    lte(userSubscription.currentPeriodEnd, now),
    isNull(userSubscription.externalSubscriptionId)
  );

/**
 * Extend a tester's subscription by one billing period and reset the
 * subscription pool to the plan price.
 */
const renew = async (
  row: UserSubscription,
  { billingPeriod, billingPeriodCount }: BillingCycle,
  now: Date,
  executor: DatabaseExecutor
): Promise<RowOutcome> => {
  const periodStart = row.currentPeriodEnd;
  const periodEnd = calculatePeriodEnd(
    periodStart,
    billingPeriod,
    billingPeriodCount
  );

  await executor
    .update(userSubscription)
    .set({
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      nextBillingDate: calculateNextBillingDate(
        periodStart,
        billingPeriod,
        billingPeriodCount
      ),
      updatedAt: now,
    })
    .where(eq(userSubscription.id, row.id));

  const price = await priceForCurrency(
    row.subscriptionId,
    row.currencyCode,
    executor
  );

  if (price == null) {
    console.error(
      `${LOG_PREFIX} No ${row.currencyCode} price for subscription ${row.subscriptionId}, skipping pool reset`
    );
    return "renewed_without_price";
  }

  await resetSubscriptionPool(
    {
      userId: row.userId,
      amount: price,
      currencyCode: row.currencyCode,
      type: "subscription_renewal",
      referenceId: row.id,
    },
    executor
  );

  return "renewed";
};

/**
 * End a subscription whose period is not backed by a payment and move the user
 * to the free state (empty subscription pool, top-up pool untouched).
 */
const expire = async (
  row: UserSubscription,
  now: Date,
  executor: DatabaseExecutor
): Promise<RowOutcome> => {
  await executor
    .update(userSubscription)
    .set({ status: "expired", updatedAt: now })
    .where(eq(userSubscription.id, row.id));

  // assignFreePlan no-ops when the user has another active subscription.
  await assignFreePlan(row.userId, executor);

  return "expired";
};

/** One row in one transaction: its change and the pool commit together. */
const processRow = async (
  due: DueSubscription,
  now: Date
): Promise<RowOutcome> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId: due.sub.userId }, tx);

    const [row] = await tx
      .select()
      .from(userSubscription)
      .where(and(eq(userSubscription.id, due.sub.id), dueCondition(now)))
      .for("update")
      .limit(1);

    if (!row) {
      return "skipped";
    }

    const action = decidePeriodEndAction({
      externalSubscriptionId: row.externalSubscriptionId,
      isTester: due.isTester,
    });

    if (action === "renew") {
      return await renew(row, due, now, tx);
    }

    return action === "expire" ? await expire(row, now, tx) : "skipped";
  });

/** Renew testers' ended subscriptions and expire everyone else's. */
export const processEndedPeriods = async (
  now: Date = new Date()
): Promise<EndedPeriodsResult> => {
  const dueSubscriptions = await db
    .select({
      sub: userSubscription,
      billingPeriod: subscription.billingPeriod,
      billingPeriodCount: subscription.billingPeriodCount,
      isTester: user.isTester,
    })
    .from(userSubscription)
    .innerJoin(
      subscription,
      eq(userSubscription.subscriptionId, subscription.id)
    )
    .innerJoin(user, eq(userSubscription.userId, user.id))
    .where(dueCondition(now));

  console.log(
    `${LOG_PREFIX} Found ${dueSubscriptions.length} non-recurring subscriptions past period end`
  );

  const result: EndedPeriodsResult = {
    renewed: 0,
    expired: 0,
    balancesReset: 0,
    failedCount: 0,
  };

  for (const due of dueSubscriptions) {
    const { id, userId } = due.sub;

    // One failing row must not stop the others.
    try {
      const outcome = await processRow(due, now);
      console.log(
        `${LOG_PREFIX} Subscription ${id} of user ${userId}: ${outcome}`
      );
      if (outcome === "expired") {
        result.expired++;
      } else if (outcome !== "skipped") {
        result.renewed++;
        if (outcome === "renewed") {
          result.balancesReset++;
        } else {
          // The period moved and the pool did not: a person has to look.
          result.failedCount++;
        }
      }
    } catch (error) {
      result.failedCount++;
      console.error(
        `${LOG_PREFIX} Failed to process subscription ${id} of user ${userId}:`,
        error
      );
    }
  }

  return result;
};
