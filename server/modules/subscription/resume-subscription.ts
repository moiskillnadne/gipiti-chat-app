import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { minorToMajorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import { subscription, userSubscription } from "@/server/db/schema";
import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";
import {
  createSubscription,
  findSubscriptions,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import type {
  CloudPaymentsSubscription,
  CreateSubscriptionParams,
} from "@/server/integrations/cloudpayments/cloudpayments-types";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  getActiveStatusSubscription,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { resolveRecurrentInterval } from "@/server/modules/subscription/recurrent-interval";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

export type ResumeOutcome =
  /** A fresh CloudPayments recurring subscription was created. */
  | "resumed"
  /** Nothing to do — the subscription was never pending cancellation. */
  | "already_active"
  /**
   * Cancellation flags cleared without touching CloudPayments — either the
   * CP subscription is still active, or the row has no card token (non-CP
   * test subscriptions renewed by cron).
   */
  | "flags_cleared"
  /** The paid period already ended — the user must re-subscribe. */
  | "expired"
  /** CloudPayments rejected or failed the subscription create call. */
  | "cp_failed";

export type ResumeResult = {
  outcome: ResumeOutcome;
};

async function clearCancellationFlags(rowId: string): Promise<void> {
  await db
    .update(userSubscription)
    .set({ cancelAtPeriodEnd: false, cancelledAt: null, updatedAt: new Date() })
    .where(eq(userSubscription.id, rowId));
}

/** Point the row at its recurrent and drop the cancellation flags. */
async function attachRecurrent(
  rowId: string,
  externalSubscriptionId: string
): Promise<void> {
  await db
    .update(userSubscription)
    .set({
      externalSubscriptionId,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      updatedAt: new Date(),
    })
    .where(eq(userSubscription.id, rowId));
}

/**
 * A recurrent an earlier resume created without us hearing the answer: active,
 * with the same first charge date and price.
 */
async function findCreatedRecurrent({
  accountId,
  startDate,
  amount,
  currency,
}: CreateSubscriptionParams): Promise<CloudPaymentsSubscription | undefined> {
  const response = await findSubscriptions(accountId);
  const recurrents = response.Success ? (response.Model ?? []) : [];

  return recurrents.find(
    (recurrent) =>
      recurrent.Status === "Active" &&
      recurrent.StartDateIso?.slice(0, startDate.length) === startDate &&
      recurrent.Amount === amount &&
      recurrent.Currency === currency
  );
}

/** The same for every attempt to make the same recurrent, and only for those. */
const createRequestId = (
  row: { id: string; externalSubscriptionId: string | null },
  params: CreateSubscriptionParams
): string =>
  createHash("sha256")
    .update(JSON.stringify([row.id, row.externalSubscriptionId, params]))
    .digest("hex");

/**
 * Re-enables auto-renewal for a soft-cancelled subscription. CloudPayments
 * subscriptions cannot be reactivated after cancellation, so a new recurring
 * subscription is created from the stored card token with its first charge
 * at the current period boundary. The renewal then flows through the regular
 * `pay`/`recurrent` webhooks, which resolve the row by the new external id.
 *
 * A second try is safe after a create whose answer was lost: the recurrent it
 * made is looked up first, and the create carries an idempotency id.
 */
export async function resumeSubscription(
  userId: string
): Promise<ResumeResult> {
  const row = await getActiveStatusSubscription(userId);
  if (!row) {
    // The cleanup-cancelled cron already flipped the row to a terminal state.
    return { outcome: "expired" };
  }
  if (!row.cancelAtPeriodEnd) {
    return { outcome: "already_active" };
  }
  if (row.currentPeriodEnd.getTime() <= Date.now()) {
    // CP requires a future StartDate; the period boundary has passed.
    return { outcome: "expired" };
  }

  // If CloudPayments never actually cancelled (e.g. the cancel flag came from
  // a webhook race), clearing our flags is enough — keep the existing CP id.
  if (row.externalSubscriptionId) {
    try {
      const current = await getSubscription(row.externalSubscriptionId);
      if (current.Success && current.Model.Status === "Active") {
        await clearCancellationFlags(row.id);
        return { outcome: "flags_cleared" };
      }
    } catch (error) {
      // A silent provider says nothing about the recurrent: it may still be
      // active, and a second one would charge the card twice.
      if (error instanceof OutboundTimeoutError) {
        console.error("Resume subscription: provider did not answer", {
          userId,
          externalSubscriptionId: row.externalSubscriptionId,
          error,
        });
        return { outcome: "cp_failed" };
      }
      // CP lookup failed — fall through to creating a fresh subscription.
    }
  }

  if (!row.cardToken) {
    await clearCancellationFlags(row.id);
    return { outcome: "flags_cleared" };
  }

  const [userRecord, catalogRows, priceMinor, minorUnits] = await Promise.all([
    getUserById(userId),
    db
      .select()
      .from(subscription)
      .where(eq(subscription.id, row.subscriptionId))
      .limit(1),
    priceForCurrency(row.subscriptionId, row.currencyCode),
    getMinorUnits(row.currencyCode),
  ]);

  const catalog = catalogRows[0];
  if (!(userRecord?.email && catalog) || priceMinor == null) {
    console.error("Resume subscription: missing user/catalog/price data", {
      userId,
      subscriptionId: row.subscriptionId,
    });
    return { outcome: "cp_failed" };
  }

  const { interval, period } = resolveRecurrentInterval(
    catalog.billingPeriod,
    catalog.billingPeriodCount
  );

  // CloudPayments expects a UTC datetime without timezone suffix.
  const startDate = row.currentPeriodEnd.toISOString().slice(0, 19);

  const params: CreateSubscriptionParams = {
    token: row.cardToken,
    accountId: userId,
    description: `Подписка ${catalog.displayName ?? catalog.code}`,
    email: userRecord.email,
    amount: minorToMajorUnits(priceMinor, minorUnits),
    currency: row.currencyCode,
    requireConfirmation: false,
    startDate,
    interval,
    period,
  };

  try {
    const created = await findCreatedRecurrent(params);
    if (created) {
      await attachRecurrent(row.id, created.Id);
      console.log("Subscription resumed with an existing recurrent:", {
        userId,
        externalSubscriptionId: created.Id,
      });
      return { outcome: "resumed" };
    }

    const response = await createSubscription({
      ...params,
      requestId: createRequestId(row, params),
    });

    if (!(response.Success && response.Model?.Id)) {
      console.error(
        "CloudPayments subscription create failed on resume:",
        response.Message
      );
      return { outcome: "cp_failed" };
    }

    console.log("Subscription resumed via new CloudPayments subscription:", {
      userId,
      externalSubscriptionId: response.Model.Id,
      requestedStartDate: startDate,
      startDateIso: response.Model.StartDateIso,
    });

    await attachRecurrent(row.id, response.Model.Id);

    return { outcome: "resumed" };
  } catch (error) {
    console.error("Failed to resume subscription:", error);
    return { outcome: "cp_failed" };
  }
}
