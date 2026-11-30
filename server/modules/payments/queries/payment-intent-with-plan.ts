import type { PaymentIntent } from "@/server/db/schema";
import { subscription } from "@/server/db/schema";

/** The catalog plan of a subscription intent. */
export type IntentPlan = {
  code: string;
  displayName: string | null;
  billingPeriod: string;
  billingPeriodCount: number;
};

/** An intent row with its plan; `plan` is null for a top-up. */
export type PaymentIntentWithPlan = {
  intent: PaymentIntent;
  plan: IntentPlan | null;
};

/** The plan columns a left join on `Subscription` brings along. */
export const intentPlanColumns = {
  planCode: subscription.code,
  planDisplayName: subscription.displayName,
  planBillingPeriod: subscription.billingPeriod,
  planBillingPeriodCount: subscription.billingPeriodCount,
};

type JoinedPlanColumns = {
  planCode: string | null;
  planDisplayName: string | null;
  planBillingPeriod: string | null;
  planBillingPeriodCount: number | null;
};

export const toPaymentIntentWithPlan = (
  intent: PaymentIntent,
  joined: JoinedPlanColumns
): PaymentIntentWithPlan => ({
  intent,
  plan:
    joined.planCode === null ||
    joined.planBillingPeriod === null ||
    joined.planBillingPeriodCount === null
      ? null
      : {
          code: joined.planCode,
          displayName: joined.planDisplayName,
          billingPeriod: joined.planBillingPeriod,
          billingPeriodCount: joined.planBillingPeriodCount,
        },
});
