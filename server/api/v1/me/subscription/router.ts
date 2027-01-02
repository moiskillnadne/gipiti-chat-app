import { requireAuth } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { readRetentionDiscountFlag } from "@/server/http/read-retention-discount-flag";
import {
  type AcceptDiscountOutcome,
  acceptDiscount,
} from "@/server/modules/subscription/discount/accept-discount";
import { findDiscountOfUser } from "@/server/modules/subscription/discount/find-discount";

import { loadSubscription } from "./load-subscription";

/**
 * The flag refuses only a new acceptance: with a discount already written down,
 * a repeat after no answer has to work whatever the flag says.
 */
const accept = async (userId: string): Promise<AcceptDiscountOutcome> => {
  const isAllowed =
    (await findDiscountOfUser(userId)) !== null ||
    (await readRetentionDiscountFlag(userId));

  return isAllowed ? await acceptDiscount(userId) : "not_eligible";
};

export const meSubscriptionRouter = {
  get: v1.me.subscription.get.use(requireAuth).handler(async ({ context }) => ({
    subscription: await loadSubscription(context.principal.userId),
  })),

  // Up to four calls to the provider of 10 s each, within the route's 60 s.
  acceptDiscount: v1.me.subscription.acceptDiscount
    .use(requireAuth)
    .handler(async ({ context }) => {
      const { userId } = context.principal;
      const outcome = await accept(userId);

      return { outcome, subscription: await loadSubscription(userId) };
    }),
};
