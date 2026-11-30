import { and, eq } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { paymentIntent, subscription } from "@/server/db/schema";
import {
  intentPlanColumns,
  type PaymentIntentWithPlan,
  toPaymentIntentWithPlan,
} from "@/server/modules/payments/queries/payment-intent-with-plan";

/** The caller's intent made with this idempotency key, with its plan. */
export const findIntentByKey = async (
  { userId, idempotencyKey }: { userId: string; idempotencyKey: string },
  executor: DatabaseExecutor = db
): Promise<PaymentIntentWithPlan | null> => {
  const [row] = await executor
    .select({ intent: paymentIntent, ...intentPlanColumns })
    .from(paymentIntent)
    .leftJoin(subscription, eq(paymentIntent.subscriptionId, subscription.id))
    .where(
      and(
        eq(paymentIntent.userId, userId),
        eq(paymentIntent.idempotencyKey, idempotencyKey)
      )
    )
    .limit(1);

  return row ? toPaymentIntentWithPlan(row.intent, row) : null;
};
