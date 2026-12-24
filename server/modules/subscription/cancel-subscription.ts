import { and, desc, eq, inArray, lte, or } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { type UserSubscription, userSubscription } from "@/server/db/schema";
import {
  cancelSubscription as cancelProviderSubscription,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsSubscriptionStatus } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";

/** Provider statuses after which the card is never charged again. */
const NO_MORE_CHARGES_STATUSES: ReadonlySet<CloudPaymentsSubscriptionStatus> =
  new Set(["Cancelled", "Rejected", "Expired"]);

const LOG_PREFIX = "[Subscription:Cancel]";

/** `closed`: the subscription is over now; `scheduled`: the cron closes it at period end. */
export type CancelOutcome = "closed" | "scheduled";

export type CancelSubscriptionResult =
  | {
      kind: "cancelled";
      outcome: CancelOutcome;
      subscription: UserSubscription;
    }
  | { kind: "not_found" }
  | { kind: "provider_refused" }
  | { kind: "provider_not_confirmed" }
  | { kind: "provider_error" }
  | { kind: "failed" };

type ProviderResult =
  | { kind: "stopped"; providerStatus: CloudPaymentsSubscriptionStatus }
  | {
      kind: "provider_refused" | "provider_not_confirmed";
      providerStatus?: CloudPaymentsSubscriptionStatus;
    }
  | { kind: "provider_error"; error: unknown };

type StopAllResult =
  | { kind: "stopped"; providerStatuses: CloudPaymentsSubscriptionStatus[] }
  | { kind: Exclude<ProviderResult["kind"], "stopped"> };

type CancellableSubscriptions = {
  /** The `active` row; without one, the `past_due` row with the latest period end. */
  main: UserSubscription;
  /** Every other row is `past_due`: only one `active` row can exist. */
  others: UserSubscription[];
};

const findCancellableSubscriptions = async (
  userId: string
): Promise<CancellableSubscriptions | null> => {
  const rows = await db
    .select()
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.userId, userId),
        inArray(userSubscription.status, ["active", "past_due"])
      )
    )
    .orderBy(desc(userSubscription.currentPeriodEnd));

  const main = rows.find((row) => row.status === "active") ?? rows[0];

  if (!main) {
    return null;
  }

  return { main, others: rows.filter((row) => row.id !== main.id) };
};

/**
 * Cancel at the provider, then read the status: the status decides, because a
 * recurrent the provider already ended refuses the cancel call.
 */
const stopProviderCharges = async (
  externalSubscriptionId: string
): Promise<ProviderResult> => {
  try {
    const cancelResponse = await cancelProviderSubscription(
      externalSubscriptionId
    );
    const statusResponse = await getSubscription(externalSubscriptionId);
    const providerStatus = statusResponse.Success
      ? statusResponse.Model.Status
      : undefined;

    if (providerStatus && NO_MORE_CHARGES_STATUSES.has(providerStatus)) {
      return { kind: "stopped", providerStatus };
    }

    return {
      kind: cancelResponse.Success
        ? "provider_not_confirmed"
        : "provider_refused",
      providerStatus,
    };
  } catch (error) {
    // Nobody knows whether the provider will keep charging.
    return { kind: "provider_error", error };
  }
};

/**
 * Stop every recurrent behind the rows: a `past_due` row left by an earlier
 * plan keeps its own, which can still charge the card. Each one is tried even
 * after a failure. The rows come main first, so that our own Cancelled webhook
 * reaches the main row before any other.
 */
const stopAllProviderCharges = async (
  rows: UserSubscription[]
): Promise<StopAllResult> => {
  const rowsByExternalId = new Map<string, UserSubscription>();
  for (const row of rows) {
    const externalId = row.externalSubscriptionId;
    if (externalId && !rowsByExternalId.has(externalId)) {
      rowsByExternalId.set(externalId, row);
    }
  }

  const providerStatuses: CloudPaymentsSubscriptionStatus[] = [];
  let failure: StopAllResult | null = null;

  for (const [externalSubscriptionId, row] of rowsByExternalId) {
    const provider = await stopProviderCharges(externalSubscriptionId);

    if (provider.kind === "stopped") {
      providerStatuses.push(provider.providerStatus);
      continue;
    }

    const { kind, ...details } = provider;
    console.error(`${LOG_PREFIX} refused`, {
      userId: row.userId,
      subscriptionId: row.id,
      status: row.status,
      externalSubscriptionId,
      reason: kind,
      ...details,
    });
    failure ??= { kind };
  }

  return failure ?? { kind: "stopped", providerStatuses };
};

/**
 * The other `past_due` rows are over once their recurrents are stopped. Our own
 * Cancelled webhook may already have made one `active` with the cancel flag: it
 * must be closed too, or the main row could not become the only `active` one.
 */
const closeLeftoverSubscriptions = async (
  rows: UserSubscription[],
  now: Date
): Promise<void> => {
  if (rows.length === 0) {
    return;
  }

  await db
    .update(userSubscription)
    .set({
      status: "cancelled",
      cancelAtPeriodEnd: true,
      cancelledAt: now,
      updatedAt: now,
    })
    .where(
      and(
        inArray(
          userSubscription.id,
          rows.map((row) => row.id)
        ),
        or(
          eq(userSubscription.status, "past_due"),
          and(
            eq(userSubscription.status, "active"),
            eq(userSubscription.cancelAtPeriodEnd, true)
          )
        )
      )
    );
};

/**
 * Close a `past_due` row whose paid period is over. One conditional update, so
 * a retry charge that just extended the period is not thrown away. `active` is
 * accepted because our own `recurrent` Cancelled webhook may have come first.
 */
const closeEndedSubscription = async (
  subscriptionRowId: string,
  now: Date
): Promise<UserSubscription | null> => {
  const [closed] = await db
    .update(userSubscription)
    .set({
      status: "cancelled",
      cancelAtPeriodEnd: true,
      cancelledAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(userSubscription.id, subscriptionRowId),
        inArray(userSubscription.status, ["past_due", "active"]),
        lte(userSubscription.currentPeriodEnd, now)
      )
    )
    .returning();

  return closed ?? null;
};

/**
 * The same state the `recurrent` Cancelled webhook writes. The row must leave
 * `past_due`: the `cleanup-cancelled` cron reads only `active` rows.
 */
const scheduleCancellation = async (
  row: UserSubscription,
  now: Date
): Promise<void> => {
  await db
    .update(userSubscription)
    .set({
      status: "active",
      cancelAtPeriodEnd: true,
      cancelledAt: row.cancelledAt ?? now,
      updatedAt: now,
    })
    .where(
      and(
        eq(userSubscription.id, row.id),
        // A row closed meanwhile (refund, new purchase) must stay closed.
        inArray(userSubscription.status, ["past_due", "active"])
      )
    );
};

const downgradeToFreePlan = async (userId: string): Promise<void> => {
  try {
    await assignFreePlan(userId);
  } catch (error) {
    console.error(`${LOG_PREFIX} failed to assign the free plan`, {
      userId,
      error,
    });
  }
};

const applyCancellation = async (
  row: UserSubscription,
  now: Date
): Promise<CancelOutcome> => {
  if (row.status !== "past_due") {
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true, cancelledAt: now })
      .where(eq(userSubscription.id, row.id));

    return "scheduled";
  }

  const isPeriodOver = row.currentPeriodEnd.getTime() <= now.getTime();

  if (isPeriodOver && (await closeEndedSubscription(row.id, now))) {
    await downgradeToFreePlan(row.userId);
    return "closed";
  }

  await scheduleCancellation(row, now);
  return "scheduled";
};

/**
 * Cancel the user's subscription: stop the provider's charges first and change
 * nothing locally until it is certain that no more will come.
 */
export async function cancelSubscription({
  userId,
  now = new Date(),
}: {
  userId: string;
  now?: Date;
}): Promise<CancelSubscriptionResult> {
  let row: UserSubscription | undefined;

  try {
    const found = await findCancellableSubscriptions(userId);

    if (!found) {
      console.warn(`${LOG_PREFIX} refused`, { userId, reason: "not_found" });
      return { kind: "not_found" };
    }

    row = found.main;

    const provider = await stopAllProviderCharges([row, ...found.others]);

    if (provider.kind !== "stopped") {
      return { kind: provider.kind };
    }

    // Before the main row: a main row that becomes `active` must find no other.
    await closeLeftoverSubscriptions(found.others, now);
    const outcome = await applyCancellation(row, now);

    console.log(`${LOG_PREFIX} cancelled`, {
      userId,
      subscriptionId: row.id,
      status: row.status,
      outcome,
      providerStatuses: provider.providerStatuses,
      closedSubscriptionIds: found.others.map((other) => other.id),
    });

    return { kind: "cancelled", outcome, subscription: row };
  } catch (error) {
    console.error(`${LOG_PREFIX} refused`, {
      userId,
      reason: "unexpected_error",
      subscriptionId: row?.id,
      status: row?.status,
      error,
    });
    return { kind: "failed" };
  }
}
