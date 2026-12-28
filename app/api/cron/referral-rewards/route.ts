import { withCron } from "@/server/cron/with-cron";
import { settleDueReferrals } from "@/server/modules/referrals/settle-due-referrals";

export const maxDuration = 300;

/**
 * Referral bonuses, scheduled hourly in `vercel.json`: pays inviters whose hold
 * is over and catches up on payments and refunds the webhook did not reconcile.
 */
export const GET = withCron({
  name: "referral-rewards",
  failureMessage: "Referral rewards failed",
  run: () => settleDueReferrals(),
});
