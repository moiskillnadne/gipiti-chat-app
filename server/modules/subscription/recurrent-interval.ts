import type { CloudPaymentsInterval } from "@/server/integrations/cloudpayments/cloudpayments-types";

export type RecurrentInterval = {
  interval: CloudPaymentsInterval;
  period: number;
};

/**
 * The CloudPayments recurrence (`interval` and `period`) that bills a catalog
 * plan once per billing period. CloudPayments has no yearly interval, so an
 * annual plan is twelve months.
 */
export const resolveRecurrentInterval = (
  billingPeriod: string,
  billingPeriodCount: number
): RecurrentInterval => {
  switch (billingPeriod) {
    case "daily":
      return { interval: "Day", period: billingPeriodCount };
    case "weekly":
      return { interval: "Week", period: billingPeriodCount };
    case "annual":
      return { interval: "Month", period: 12 * billingPeriodCount };
    default:
      return { interval: "Month", period: billingPeriodCount };
  }
};
