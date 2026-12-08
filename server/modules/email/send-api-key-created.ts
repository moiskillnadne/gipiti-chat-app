import { emailConfig, resend } from "@/server/integrations/resend/client";
import {
  getApiKeyCreatedEmailHtml,
  getApiKeyCreatedEmailSubject,
  getApiKeyCreatedEmailText,
} from "./templates/api-key-created";

type SendApiKeyCreatedEmailParams = {
  email: string;
  keyName: string;
  /** The masked key (`sk-gipiti-Xk3f…a91Q`). The full key is never mailed. */
  displayKey: string;
  createdAt: Date;
};

/**
 * Tell the owner a new API key was issued, so a stolen session cannot do it
 * unnoticed. Never throws: a failed send is logged and reported in the
 * result, and the caller does not fail because of it.
 */
export const sendApiKeyCreatedEmail = async ({
  email,
  keyName,
  displayKey,
  createdAt,
}: SendApiKeyCreatedEmailParams): Promise<{
  success: boolean;
  error?: string;
}> => {
  try {
    const templateProps = {
      keyName,
      displayKey,
      timestamp: createdAt,
      resetUrl: `${emailConfig.appUrl}/forgot-password`,
    };

    const response = await resend.emails.send({
      from: emailConfig.from,
      to: email,
      subject: getApiKeyCreatedEmailSubject(),
      html: getApiKeyCreatedEmailHtml(templateProps),
      text: getApiKeyCreatedEmailText(templateProps),
    });

    if (response.error) {
      console.error("Failed to send API key created email:", response.error);

      return { success: false, error: response.error.message };
    }

    return { success: true };
  } catch (error) {
    console.error("Error sending API key created email:", error);

    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
};
