import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { unauthorizedError } from "@/server/api/_kit/common-errors";
import { referralSummarySchema } from "@/server/api/v1/_schemas/referral";
import { referralForbiddenWithReason } from "@/server/api/v1/_schemas/referral-errors";

export const meReferralContract = {
  get: oc
    .errors({ ...unauthorizedError, ...referralForbiddenWithReason })
    .route({
      method: "GET",
      path: "/me/referral",
      spec: callerAccess("required"),
      summary: "The caller's invite link and who came through it",
      description:
        "403 `referral_unavailable` when the feature is off for the account. Bonuses already promised are paid either way.",
      tags: ["me"],
    })
    .output(referralSummarySchema),
};
