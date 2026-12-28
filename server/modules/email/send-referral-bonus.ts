import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { formatCurrency } from "@/lib/billing/money";
import { emailConfig, resend } from "@/server/integrations/resend/client";
import {
  getReferralBonusEmailHtml,
  getReferralBonusEmailSubject,
  getReferralBonusEmailText,
} from "./templates/referral-bonus";

/** A hung send must not keep the function alive for long. */
const SEND_TIMEOUT_MS = 10_000;

const timeoutAfter = (milliseconds: number): Promise<never> =>
  new Promise((_resolve, reject) => {
    setTimeout(
      () => reject(new Error(`Email send timed out after ${milliseconds} ms`)),
      milliseconds
    ).unref?.();
  });

/**
 * Tell an inviter that the referral bonus is on the balance. Never throws: a
 * failed send is logged and reported in the result.
 */
export const sendReferralBonusEmail = async ({
  email,
  bonusMinor,
}: {
  email: string;
  /** Kopecks. */
  bonusMinor: number;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    const amount = formatCurrency(bonusMinor, DEFAULT_CURRENCY_CODE);
    const templateProps = {
      amount,
      accountUrl: `${emailConfig.appUrl}/account`,
    };

    const response = await Promise.race([
      resend.emails.send({
        from: emailConfig.from,
        to: email,
        subject: getReferralBonusEmailSubject(amount),
        html: getReferralBonusEmailHtml(templateProps),
        text: getReferralBonusEmailText(templateProps),
      }),
      timeoutAfter(SEND_TIMEOUT_MS),
    ]);

    if (response.error) {
      console.error("Failed to send referral bonus email:", response.error);

      return { success: false, error: response.error.message };
    }

    return { success: true };
  } catch (error) {
    console.error("Error sending referral bonus email:", error);

    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
};
