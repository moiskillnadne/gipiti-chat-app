import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { unauthorizedError } from "@/server/api/_kit/common-errors";
import {
  acceptDiscountSchema,
  meSubscriptionSchema,
} from "@/server/api/v1/_schemas/billing";

export const meSubscriptionContract = {
  get: oc
    .errors(unauthorizedError)
    .route({
      method: "GET",
      path: "/me/subscription",
      spec: callerAccess("required"),
      summary: "The user's subscription",
      description:
        "The latest subscription of the caller: plan, status, period, price, next payment and the stored card's mask. `subscription` is null for an account that never subscribed. A subscription that has ended or expired is still returned, with `state: none`. Needs an access token or a browser session.",
      tags: ["me", "subscription"],
    })
    .output(meSubscriptionSchema),

  acceptDiscount: oc
    .errors(unauthorizedError)
    .route({
      method: "POST",
      path: "/me/subscription/discount",
      spec: callerAccess("required"),
      summary: "Take the discount instead of cancelling",
      description:
        "Lowers the next charges of the caller's subscription, as `discountOffer` of `GET /me/subscription` describes. Nothing is charged now. An account gets the discount once. Every outcome is answered 200 in `outcome`. The request waits for the payment provider and can take about 40 s; with no answer to it, send it again, which is safe. Needs an access token or a browser session.",
      tags: ["me", "subscription"],
    })
    .output(acceptDiscountSchema),
};
