import { requireAuth } from "@/server/api/_kit/middleware";
import { toReferralSummaryDto } from "@/server/api/v1/_mappers/referral";
import { v1 } from "@/server/api/v1/implementer";
import { isReferralProgramEnabled } from "@/server/flags";
import { getReferralSummary } from "@/server/modules/referrals/get-referral-summary";

export const meReferralRouter = {
  get: v1.me.referral.get
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      const isEnabled = await isReferralProgramEnabled.run({
        identify: { user: { id: userId } },
      });
      if (!isEnabled) {
        throw errors.FORBIDDEN({ data: { reason: "referral_unavailable" } });
      }

      const summary = await getReferralSummary(userId);
      // The account behind the session is gone.
      if (!summary) {
        throw errors.UNAUTHORIZED();
      }

      return toReferralSummaryDto(summary);
    }),
};
