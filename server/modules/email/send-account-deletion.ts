import { emailConfig, resend } from "@/server/integrations/resend/client";

import {
  type AccountDeletionLetter,
  buildAccountDeletedLetter,
  buildAccountDeletionCodeLetter,
} from "./templates/account-deletion";

/**
 * Never throws. A failure is logged by name only: the service's message can
 * quote the address.
 */
const send = async (
  email: string,
  letter: AccountDeletionLetter
): Promise<{ success: boolean }> => {
  try {
    const response = await resend.emails.send({
      from: emailConfig.from,
      to: email,
      ...letter,
    });
    if (response.error) {
      console.error("[account-deletion] the letter was refused", {
        errorName: response.error.name,
      });
    }

    return { success: !response.error };
  } catch (error) {
    console.error("[account-deletion] the letter was not sent", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return { success: false };
  }
};

export const sendAccountDeletionCodeEmail = ({
  email,
  code,
}: {
  email: string;
  code: string;
}): Promise<{ success: boolean }> =>
  send(email, buildAccountDeletionCodeLetter(code));

export const sendAccountDeletedEmail = ({
  email,
}: {
  email: string;
}): Promise<{ success: boolean }> => send(email, buildAccountDeletedLetter());
