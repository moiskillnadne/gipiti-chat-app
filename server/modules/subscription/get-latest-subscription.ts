import { desc, eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { subscription, userSubscription } from "@/server/db/schema";

export type BillingPeriodKey = "daily" | "weekly" | "monthly" | "annual";

export type LatestSubscription = {
  subscription: typeof userSubscription.$inferSelect;
  code: string;
  displayName: string | null;
  billingPeriod: BillingPeriodKey;
};

/**
 * The user's current subscription row joined with its catalog entry, or null
 * when the user never subscribed: the `active` row if there is one, else the
 * most recent by period end. A replaced plan waits as `past_due` until its
 * recurrent is stopped and may end later than the new one, so the period end
 * alone would show it. Shared between the subscription dashboard and the
 * top-up gating check.
 */
export async function getLatestSubscription(
  userId: string
): Promise<LatestSubscription | null> {
  const [row] = await db
    .select({
      subscription: userSubscription,
      code: subscription.code,
      displayName: subscription.displayName,
      billingPeriod: subscription.billingPeriod,
    })
    .from(userSubscription)
    .innerJoin(
      subscription,
      eq(userSubscription.subscriptionId, subscription.id)
    )
    .where(eq(userSubscription.userId, userId))
    .orderBy(
      desc(eq(userSubscription.status, "active")),
      desc(userSubscription.currentPeriodEnd)
    )
    .limit(1);

  if (!row) {
    return null;
  }

  return {
    subscription: row.subscription,
    code: row.code,
    displayName: row.displayName,
    billingPeriod: row.billingPeriod as BillingPeriodKey,
  };
}
