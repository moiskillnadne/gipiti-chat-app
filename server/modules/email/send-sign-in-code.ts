import { emailConfig, resend } from "@/server/integrations/resend/client";

import {
  getSignInCodeHtml,
  getSignInCodeSubject,
  getSignInCodeText,
} from "./templates/sign-in-code";

/**
 * Mails the code of a sign-in through a service. Never throws. A failure is
 * logged by name only: the service's message can quote the address.
 */
export const sendSignInCodeEmail = async ({
  email,
  code,
  isForFirstPassword,
}: {
  email: string;
  code: string;
  /** The letter for «Задать пароль» in the account, not for signing in. */
  isForFirstPassword: boolean;
}): Promise<{ success: boolean }> => {
  try {
    const response = await resend.emails.send({
      from: emailConfig.from,
      to: email,
      subject: getSignInCodeSubject(isForFirstPassword),
      html: getSignInCodeHtml(code, isForFirstPassword),
      text: getSignInCodeText(code, isForFirstPassword),
    });
    if (response.error) {
      console.error("[external-sign-in] the letter was refused", {
        errorName: response.error.name,
      });
    }

    return { success: !response.error };
  } catch (error) {
    console.error("[external-sign-in] the letter was not sent", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return { success: false };
  }
};
