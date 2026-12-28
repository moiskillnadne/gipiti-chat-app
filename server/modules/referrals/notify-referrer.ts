import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";

export type ReferrerNotice = {
  referrerUserId: string;
  bonusMinor: number;
};

/**
 * Tells the inviter that the bonus is on the balance. Never throws: the money
 * is already committed, and a lost letter is only logged.
 */
export const notifyReferrer = async ({
  referrerUserId,
  bonusMinor,
}: ReferrerNotice): Promise<void> => {
  try {
    const [referrer] = await db
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, referrerUserId))
      .limit(1);

    if (!referrer) {
      return;
    }

    // Loaded on demand: the email client refuses to load without its settings,
    // and the payment webhook imports this module.
    const { sendReferralBonusEmail } = await import(
      "@/server/modules/email/send-referral-bonus"
    );
    const sent = await sendReferralBonusEmail({
      email: referrer.email,
      bonusMinor,
    });
    if (!sent.success) {
      console.error("[referral] bonus email not sent", { referrerUserId });
    }
  } catch (error) {
    console.error("[referral] bonus email not sent", {
      referrerUserId,
      ...describeErrorSafely(error),
    });
  }
};
