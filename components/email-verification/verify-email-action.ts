import type { ResendVerificationActionState } from "@/app/(auth)/actions";
import { VERIFY_EMAIL_PATH } from "@/lib/auth/verify-email-path";
import { clientLog } from "@/lib/client-logger";

type SendVerificationCodeAndOpenOptions = {
  /** Read at the click, not when the toast was shown: see `useVerifyEmailAction`. */
  getEmail: () => Promise<string | null | undefined>;
  /** Held while a send is running, so a second click does nothing. */
  isSendingRef: { current: boolean };
  sendCode: (email: string) => Promise<ResendVerificationActionState>;
  openPage: (path: string) => void;
  showSendError: () => void;
};

/** `busy`: a send is already running, so this call did nothing. */
export type VerifyEmailOutcome = "opened" | "failed" | "busy";

/**
 * Sends the 6-digit code and opens the page where it is entered. The page does
 * not send a code itself, so without a sent code the user stays where they are.
 */
export const sendVerificationCodeAndOpen = async ({
  getEmail,
  isSendingRef,
  sendCode,
  openPage,
  showSendError,
}: SendVerificationCodeAndOpenOptions): Promise<VerifyEmailOutcome> => {
  if (isSendingRef.current) {
    return "busy";
  }

  isSendingRef.current = true;
  try {
    const email = await getEmail();
    if (!email) {
      showSendError();
      return "failed";
    }
    const { status } = await sendCode(email);
    // `rate_limited` means a code was sent very recently.
    if (status === "success" || status === "rate_limited") {
      openPage(VERIFY_EMAIL_PATH);
      return "opened";
    }
    showSendError();
    return "failed";
  } catch (error) {
    // The class name only: a message could carry the address.
    clientLog.error("Sending the verification code failed", {
      name: error instanceof Error ? error.name : "unknown",
    });
    showSendError();
    return "failed";
  } finally {
    isSendingRef.current = false;
  }
};
