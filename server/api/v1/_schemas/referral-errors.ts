import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";

/** Why the referral program refused a request. */
export const referralForbiddenWithReason = {
  FORBIDDEN: {
    status: 403,
    message: "This action is not allowed.",
    data: z.object({ reason: openEnum(["referral_unavailable"]) }),
  },
} as const;
