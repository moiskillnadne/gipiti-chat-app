import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  subscription,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import type { CloudPaymentsRecurrentWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { resetSubscriptionPool } from "@/server/modules/billing/balance";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";
import {
  calculateNextBillingDate,
  calculatePeriodEnd,
} from "@/server/modules/subscription/billing-periods";
import {
  isChargeApplied,
  parseProviderDate,
  reportsCharge,
} from "@/server/modules/subscription/charge-dates";
import { findDiscountOfSubscription } from "@/server/modules/subscription/discount/find-discount";
import { countDiscountCharge } from "@/server/modules/subscription/discount/record-discount-charge";
import { closeOtherSubscriptions } from "@/server/modules/subscription/queries/close-other-subscriptions";
import { hasNewerActiveSubscription } from "@/server/modules/subscription/queries/has-newer-active-subscription";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { toLogSafeError } from "@/server/webhooks/cloudpayments/log-safe-error";
import { alertExtraDiscountCharge } from "./apply-subscription-charge";
import { toNumber } from "./utils";

/**
 * The row of the recurrent the notification names. Failing that, a row of the
 * account that has no recurrent of its own: a notification about one recurrent
 * must never change a row that belongs to another.
 */
const findSubscription = async (
  accountId: string,
  externalId: string,
  executor: DatabaseExecutor
): Promise<UserSubscription | null> => {
  const [byExternal] = await executor
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.externalSubscriptionId, externalId))
    .orderBy(desc(eq(userSubscription.status, "active")))
    .limit(1);

  if (byExternal) {
    return byExternal;
  }

  const [byAccount] = await executor
    .select()
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, accountId),
        isNull(userSubscription.externalSubscriptionId),
        inArray(userSubscription.status, ["active", "past_due"])
      )
    )
    .limit(1);

  return byAccount ?? null;
};

const hasOtherActiveSubscription = async (
  row: UserSubscription,
  executor: DatabaseExecutor
): Promise<boolean> => {
  const others = await executor
    .select({ id: userSubscription.id })
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, row.userId),
        eq(userSubscription.status, "active"),
        ne(userSubscription.id, row.id)
      )
    )
    .limit(1);

  return others.length > 0;
};

/** A renewal that cannot be applied yet: the notification must come again. */
class RenewalDataMissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenewalDataMissingError";
  }
}

/** A successful charge: a new period and a full pool, once per charge. */
const applyRenewal = async (
  row: UserSubscription,
  payload: CloudPaymentsRecurrentWebhook,
  now: Date,
  executor: DatabaseExecutor
): Promise<{ isBeyondDiscount: boolean } | undefined> => {
  const { Amount, Id, LastTransactionDate, SuccessfulTransactionsNumber } =
    payload;
  const chargedAt = parseProviderDate(LastTransactionDate, now);

  if (
    !reportsCharge({
      successfulCount: SuccessfulTransactionsNumber,
      chargedAt,
    })
  ) {
    console.log(
      `[CloudPayments:Recurrent] No charge reported for subscription ${row.id}; nothing to renew`
    );
    return;
  }

  // Read before this handler's own update moves `lastPaymentDate`.
  const isApplied = isChargeApplied(row, chargedAt, now);
  const isSuperseded = await hasNewerActiveSubscription(
    { userId: row.userId, boughtAt: row.createdAt, exceptRowId: row.id },
    executor
  );

  // A closed row stays closed and a replaced one stays replaced. The money is
  // handled by `pay`, which credits it or reports it for a refund.
  if (row.status === "cancelled" || row.status === "expired" || isSuperseded) {
    console.warn(
      `[CloudPayments:Recurrent] Active for the ${isSuperseded ? "replaced" : "closed"} subscription ${row.id}; ignored`
    );
    return;
  }

  const [catalog] = await executor
    .select()
    .from(subscription)
    .where(eq(subscription.id, row.subscriptionId))
    .limit(1);

  if (!catalog) {
    throw new RenewalDataMissingError(
      `Catalog subscription ${row.subscriptionId} not found`
    );
  }

  // First: only one `active` row can exist.
  await closeOtherSubscriptions(
    {
      userId: row.userId,
      keepRowId: row.id,
      keepExternalId: row.externalSubscriptionId,
      now,
    },
    executor
  );

  if (isApplied) {
    await executor
      .update(userSubscription)
      .set({ status: "active", updatedAt: now })
      .where(eq(userSubscription.id, row.id));

    console.log(
      "[CloudPayments:Recurrent] pool already reset by pay, skipped",
      { userId: row.userId }
    );
    return;
  }

  const periodEnd = calculatePeriodEnd(
    now,
    catalog.billingPeriod,
    catalog.billingPeriodCount
  );
  const nextBilling = calculateNextBillingDate(
    now,
    catalog.billingPeriod,
    catalog.billingPeriodCount
  );
  // CloudPayments Amount is in MAJOR RUB units; store last payment in minor units.
  const paymentAmount = toNumber(Amount);
  const lastPaymentMinor =
    paymentAmount !== null ? Math.round(paymentAmount * 100) : null;

  await executor
    .update(userSubscription)
    .set({
      status: "active",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      nextBillingDate: nextBilling,
      lastPaymentDate: chargedAt ?? now,
      lastPaymentAmount: lastPaymentMinor,
      updatedAt: now,
    })
    .where(eq(userSubscription.id, row.id));

  const price = await priceForCurrency(
    row.subscriptionId,
    row.currencyCode,
    executor
  );

  if (price == null) {
    // Rolls the period back with it: never a new period with an old pool.
    throw new RenewalDataMissingError(
      `No ${row.currencyCode} price for subscription ${row.subscriptionId}`
    );
  }

  // The amount here may be the charge or the recurrent's current one, so it
  // is taken as the charge only when it is the discounted price; `pay`
  // corrects the rest.
  const discount =
    lastPaymentMinor !== null &&
    lastPaymentMinor !== price &&
    row.externalSubscriptionId === Id
      ? await findDiscountOfSubscription(row.id, executor)
      : null;
  const isDiscounted = discount?.discountedPriceMinor === lastPaymentMinor;
  const { isBeyond } =
    discount && isDiscounted
      ? await countDiscountCharge(row.id, executor)
      : { isBeyond: false };

  await resetSubscriptionPool(
    {
      userId: row.userId,
      amount: price,
      currencyCode: row.currencyCode,
      type: "subscription_renewal",
      referenceId: Id,
      metadata: {
        subscriptionCode: catalog.code,
        subscriptionId: catalog.id,
        ...(discount && isDiscounted
          ? { chargedMinor: discount.discountedPriceMinor }
          : {}),
        ...(isBeyond ? { isBeyondDiscount: true } : {}),
      },
    },
    executor
  );
  console.log(
    `[CloudPayments:Recurrent] Subscription pool reset to ${price} for user ${row.userId}`
  );

  return { isBeyondDiscount: isBeyond };
};

/** A change of the recurrent's state that brings no money. */
const applyStatusChange = async (
  row: UserSubscription,
  status: CloudPaymentsRecurrentWebhook["Status"],
  now: Date,
  executor: DatabaseExecutor
): Promise<void> => {
  // A row we already closed (e.g. after a full refund or a user's cancel) must
  // stay closed: our own recurrent cancel triggers a Cancelled notification
  // right after, and an out-of-order PastDue or Rejected must not reopen it.
  if (row.status === "cancelled" || row.status === "expired") {
    console.log(
      `[CloudPayments:Recurrent] Subscription ${row.id} already ${row.status}; ignoring ${status}`
    );
    return;
  }

  const update = async (
    values: Partial<typeof userSubscription.$inferInsert>
  ): Promise<void> => {
    await executor
      .update(userSubscription)
      .set({ ...values, updatedAt: now })
      .where(eq(userSubscription.id, row.id));
  };

  if (status === "PastDue" || status === "Rejected") {
    if (status === "Rejected") {
      console.warn(
        `[CloudPayments:Recurrent] Payment rejected for subscription ${row.id}, user ${row.userId}. Setting past_due to allow retry.`
      );
    }
    // Keeps access and lets CloudPayments retry. A single rejection does not
    // set `cancelAtPeriodEnd`.
    await update({ status: "past_due" });
    return;
  }

  if (status !== "Cancelled" && status !== "Expired") {
    return;
  }

  if (status === "Expired") {
    console.warn(
      `[CloudPayments:Recurrent] Subscription expired for ${row.id}, user ${row.userId}. Preserving access until period end.`
    );
  }

  // Keep access for the paid period but renew no more. A replaced plan has no
  // access to keep: it is closed, and only one row can be `active`.
  const isReplaced = await hasOtherActiveSubscription(row, executor);
  await update({
    status: isReplaced ? "cancelled" : "active",
    cancelAtPeriodEnd: true,
    cancelledAt: row.cancelledAt ?? now,
  });
};

export async function handleRecurrentWebhook(
  payload: CloudPaymentsRecurrentWebhook
): Promise<Response> {
  const { AccountId, Id, Status } = payload;

  if (!AccountId) {
    console.error("[CloudPayments:Recurrent] Missing AccountId");
    return Response.json({ code: 13 });
  }

  try {
    const applied = await db.transaction(async (tx) => {
      await lockSubscriptionOfUser({ userId: AccountId }, tx);

      const row = await findSubscription(AccountId, Id, tx);

      if (!row) {
        console.error(
          `[CloudPayments:Recurrent] Subscription not found: ${Id}, AccountId: ${AccountId}`
        );
        return;
      }

      const now = new Date();

      if (Status === "Active") {
        return await applyRenewal(row, payload, now, tx);
      }
      await applyStatusChange(row, Status, now, tx);
    });

    // After the commit: a failed notification comes again and counts then.
    if (applied?.isBeyondDiscount) {
      alertExtraDiscountCharge({ userId: AccountId, recurrentId: Id });
    }

    return Response.json({ code: 0 });
  } catch (error) {
    // Nothing was written. CloudPayments sends the notification again.
    console.error(
      "[CloudPayments:Recurrent] Error processing recurrent webhook:",
      toLogSafeError(error)
    );
    return Response.json({ code: 13 });
  }
}
