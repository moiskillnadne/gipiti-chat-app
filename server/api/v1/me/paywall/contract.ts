import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { unauthorizedError } from "@/server/api/_kit/common-errors";
import { paywallSchema } from "@/server/api/v1/_schemas/paywall";

export const mePaywallContract = {
  get: oc
    .errors(unauthorizedError)
    .route({
      method: "GET",
      path: "/me/paywall",
      spec: callerAccess("required"),
      summary: "Whether the caller may be shown the payment window",
      description:
        "Read from the database on every call. With the feature off for the account every flag is false and `topup` is null. Carries no prices and no payment links.",
      tags: ["me"],
    })
    .output(paywallSchema),
};
