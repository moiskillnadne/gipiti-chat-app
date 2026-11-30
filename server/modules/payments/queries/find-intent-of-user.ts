import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { paymentIntent, subscription } from "@/server/db/schema";
import {
  intentPlanColumns,
  type PaymentIntentWithPlan,
  toPaymentIntentWithPlan,
} from "@/server/modules/payments/queries/payment-intent-with-plan";

/**
 * One intent by its id, only if it belongs to the user: another user's intent
 * and a missing one look the same.
 */
export const findIntentOfUser = async (
  { userId, intentId }: { userId: string; intentId: string },
  executor: DatabaseExecutor = db
): Promise<PaymentIntentWithPlan | null> => {
  const [row] = await executor
    .select({ intent: paymentIntent, ...intentPlanColumns })
    .from(paymentIntent)
    .leftJoin(subscription, eq(paymentIntent.subscriptionId, subscription.id))
    .where(
      and(eq(paymentIntent.id, intentId), eq(paymentIntent.userId, userId))
    )
    .limit(1);

  return row ? toPaymentIntentWithPlan(row.intent, row) : null;
};
