import type { ResendVerificationActionState } from "@/app/(auth)/actions";
import { VERIFY_EMAIL_PATH } from "@/lib/auth/verify-email-path";
import { logVoiceError } from "./voice-dictation-error";

type SendVerificationCodeAndOpenOptions = {
  /** Missing while the session has no email: only the page is opened then. */
  email: string | null | undefined;
  /** Held while a send is running, so a second click does nothing. */
  isSendingRef: { current: boolean };
  sendCode: (email: string) => Promise<ResendVerificationActionState>;
  openPage: (path: string) => void;
  showSendError: () => void;
};

/**
 * Sends the 6-digit code and opens the page where it is entered. The page does
 * not send a code itself, so a failed send keeps the user where they are.
 */
export const sendVerificationCodeAndOpen = async ({
  email,
  isSendingRef,
  sendCode,
  openPage,
  showSendError,
}: SendVerificationCodeAndOpenOptions): Promise<void> => {
  if (isSendingRef.current) {
    return;
  }
  if (!email) {
    openPage(VERIFY_EMAIL_PATH);
    return;
  }

  isSendingRef.current = true;
  try {
    const { status } = await sendCode(email);
    // `rate_limited` means a code was sent very recently.
    if (status === "success" || status === "rate_limited") {
      openPage(VERIFY_EMAIL_PATH);
      return;
    }
    showSendError();
  } catch (error) {
    logVoiceError("Voice: sending the verification code failed", error);
    showSendError();
  } finally {
    isSendingRef.current = false;
  }
};
