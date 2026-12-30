import { emailConfig, resend } from "@/server/integrations/resend/client";

import {
  getSignInServiceLinkedHtml,
  getSignInServiceLinkedSubject,
  getSignInServiceLinkedText,
} from "./templates/sign-in-service-linked";

const SEND_DEADLINE_MS = 10_000;

/**
 * Tells the account's address that a way to sign in was added. Never throws
 * and never holds the caller longer than the deadline. A failure is logged by
 * name only: the service's message can quote the address.
 */
export const sendSignInServiceLinkedEmail = async ({
  email,
  service,
}: {
  email: string;
  service: string;
}): Promise<{ success: boolean }> => {
  const letter = {
    service,
    securityUrl: `${emailConfig.appUrl}/account/security`,
    resetUrl: `${emailConfig.appUrl}/forgot-password`,
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("deadline")), SEND_DEADLINE_MS);
    });
    const response = await Promise.race([
      resend.emails.send({
        from: emailConfig.from,
        to: email,
        subject: getSignInServiceLinkedSubject(service),
        html: getSignInServiceLinkedHtml(letter),
        text: getSignInServiceLinkedText(letter),
      }),
      deadline,
    ]);
    if (response.error) {
      console.error("[external-sign-in] the link notice was refused", {
        errorName: response.error.name,
      });
    }

    return { success: !response.error };
  } catch (error) {
    console.error("[external-sign-in] the link notice was not sent", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return { success: false };
  } finally {
    clearTimeout(timer);
  }
};
