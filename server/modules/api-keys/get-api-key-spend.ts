import { startOfMoscowMonth } from "@/server/modules/billing/moscow-month";
import { sumApiKeySpendSince } from "@/server/modules/billing/queries/sum-api-key-spend";

/**
 * What each of the given keys has spent since the start of the current month
 * (00:00 Moscow time on the 1st), in minor units of the owner's balance
 * currency. Every requested key is in the result, 0 when it spent nothing.
 */
export const getApiKeySpendThisMonth = (
  keyIds: readonly string[],
  now: Date = new Date()
): Promise<Map<string, number>> =>
  sumApiKeySpendSince({ keyIds, since: startOfMoscowMonth(now) });
