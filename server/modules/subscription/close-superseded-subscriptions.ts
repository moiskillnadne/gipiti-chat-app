import {
  and,
  asc,
  eq,
  exists,
  gte,
  isNotNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/server/db/connection";
import { type UserSubscription, userSubscription } from "@/server/db/schema";
import { CLOUDPAYMENTS_TIMEOUT_MS } from "@/server/integrations/cloudpayments/cloudpayments";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";
import { assignFreePlan } from "@/server/modules/subscription/subscription-init";

const LOG_PREFIX = "[Cron:CleanupCancelled]";

/** For all the provider calls of one run; well inside the route's `maxDuration`. */
export const SUPERSEDED_TIME_BUDGET_MS = 200_000;

/** A row costs at most two provider calls: the cancel and the status. */
const ROW_WORST_CASE_MS = 2 * CLOUDPAYMENTS_TIMEOUT_MS;

export type CloseSupersededResult = {
  closed: number;
  /** Rows left as they were; the next run picks them up again. */
  failedCount: number;
  /** Rows not tried because the time budget ran out. */
  deferredCount: number;
};

/**
 * `past_due` rows with a recurrent of their own that will not be renewed: the
 * user has bought a newer plan that is `active`, or the row is flagged for
 * cancel and its period is over (`retireReplacedSubscriptions` after a full
 * refund).
 */
const findSupersededRows = async (): Promise<UserSubscription[]> => {
  const newer = alias(userSubscription, "newer");

  return await db
    .select()
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.status, "past_due"),
        isNotNull(userSubscription.externalSubscriptionId),
        or(
          and(
            eq(userSubscription.cancelAtPeriodEnd, true),
            lte(userSubscription.currentPeriodEnd, new Date())
          ),
          exists(
            db
              .select({ id: newer.id })
              .from(newer)
              .where(
                and(
                  eq(newer.userId, userSubscription.userId),
                  eq(newer.status, "active"),
                  ne(newer.id, userSubscription.id),
                  gte(newer.createdAt, userSubscription.createdAt),
                  sql`${newer.externalSubscriptionId} IS DISTINCT FROM ${userSubscription.externalSubscriptionId}`
                )
              )
          )
        )
      )
    )
    // Least recently tried first, so failing rows cannot starve the others.
    .orderBy(asc(userSubscription.updatedAt));
};

/**
 * Stop the recurrent of one replaced row and only then close it. The provider
 * is called outside any transaction. Throws when the provider did not confirm.
 */
const closeRow = async (row: UserSubscription): Promise<void> => {
  const externalId = row.externalSubscriptionId;
  if (!externalId) {
    return;
  }

  const provider = await stopProviderCharges(externalId);
  if (provider.kind !== "stopped") {
    throw new Error(`Recurrent ${externalId} not stopped: ${provider.kind}`, {
      cause: provider.kind === "provider_error" ? provider.error : undefined,
    });
  }

  const now = new Date();

  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId: row.userId }, tx);

    // Our own Cancelled webhook may have closed the row meanwhile.
    const closed = await tx
      .update(userSubscription)
      .set({
        status: "cancelled",
        cancelAtPeriodEnd: true,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(userSubscription.id, row.id),
          eq(userSubscription.status, "past_due")
        )
      )
      .returning({ id: userSubscription.id });

    // No-ops while the newer plan is active; after a refund of that plan the
    // user is left with no subscription.
    if (closed.length > 0) {
      await assignFreePlan(row.userId, tx);
    }
  });
};

/** Keeps the row for the next run, behind the rows not tried yet. */
const markTried = async (row: UserSubscription): Promise<void> => {
  await db
    .update(userSubscription)
    .set({ updatedAt: new Date() })
    .where(eq(userSubscription.id, row.id));
};

/**
 * Finish replacing the plans a new purchase left behind. The provider may hang,
 * so the run stops while a whole row still fits in its time budget.
 */
export const closeSupersededSubscriptions = async ({
  timeBudgetMs = SUPERSEDED_TIME_BUDGET_MS,
}: {
  timeBudgetMs?: number;
} = {}): Promise<CloseSupersededResult> => {
  const deadline = Date.now() + timeBudgetMs;
  const rows = await findSupersededRows();
  let closed = 0;
  let failedCount = 0;

  for (const row of rows) {
    if (Date.now() + ROW_WORST_CASE_MS > deadline) {
      break;
    }

    try {
      await closeRow(row);
      closed++;
      console.log(
        `${LOG_PREFIX} Closed replaced subscription ${row.id} of user ${row.userId}`
      );
    } catch (error) {
      failedCount++;
      console.error(
        `${LOG_PREFIX} Failed to close replaced subscription ${row.id} of user ${row.userId}:`,
        error
      );
      await markTried(row);
    }
  }

  const deferredCount = rows.length - closed - failedCount;
  if (deferredCount > 0) {
    console.warn(
      `${LOG_PREFIX} Out of time: ${deferredCount} replaced subscriptions left for the next run`
    );
  }

  return { closed, failedCount, deferredCount };
};
