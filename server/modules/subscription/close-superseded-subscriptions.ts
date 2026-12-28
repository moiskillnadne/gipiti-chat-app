import { and, eq, exists, gt, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/server/db/connection";
import { type UserSubscription, userSubscription } from "@/server/db/schema";
import { stopProviderCharges } from "@/server/modules/subscription/stop-provider-charges";

const LOG_PREFIX = "[Cron:CleanupCancelled]";

export type CloseSupersededResult = {
  closed: number;
  /** Rows left as they were; the next run picks them up again. */
  failedCount: number;
};

/**
 * `past_due` rows with a recurrent of their own whose user has bought a newer
 * plan that is `active`.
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
        exists(
          db
            .select({ id: newer.id })
            .from(newer)
            .where(
              and(
                eq(newer.userId, userSubscription.userId),
                eq(newer.status, "active"),
                gt(newer.createdAt, userSubscription.createdAt),
                sql`${newer.externalSubscriptionId} IS DISTINCT FROM ${userSubscription.externalSubscriptionId}`
              )
            )
        )
      )
    );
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

  // Our own Cancelled webhook may have closed the row meanwhile.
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
        eq(userSubscription.id, row.id),
        eq(userSubscription.status, "past_due")
      )
    );
};

/** Finish replacing the plans a new purchase left behind. */
export const closeSupersededSubscriptions =
  async (): Promise<CloseSupersededResult> => {
    const rows = await findSupersededRows();
    let closed = 0;
    let failedCount = 0;

    for (const row of rows) {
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
      }
    }

    return { closed, failedCount };
  };
