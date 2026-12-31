"use client";

import { useState } from "react";

import { api } from "@/client/shared/api/orpc-client";
import { signOutToLogin } from "@/components/sign-out-to-login";
import { describeCodeRequestFailure } from "../_lib/account-deletion";
import { CODE_LENGTH } from "../_lib/set-password";

const emptyDigits = (): string[] => new Array<string>(CODE_LENGTH).fill("");

/** The mailed code of an account without a password. */
export const useDeletionCode = ({
  onPasswordRequired,
}: {
  onPasswordRequired: () => void;
}) => {
  const [isSent, setIsSent] = useState(false);
  const [digits, setDigits] = useState(emptyDigits);
  const [resendAt, setResendAt] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const start = (seconds: number): void => {
    setIsSent(true);
    setResendAt(Date.now() + seconds * 1000);
  };

  const request = async (): Promise<void> => {
    if (isSending) {
      return;
    }
    setIsSending(true);
    setErrorKey(null);
    try {
      await api.me.deletion.requestCode();
      setDigits(emptyDigits());
      // The API sends one letter a minute and does not say so on success.
      start(60);
    } catch (error) {
      const failure = describeCodeRequestFailure(error);
      if (failure.kind === "wait") {
        start(failure.seconds);
      } else if (failure.kind === "session_lost") {
        await signOutToLogin();
      } else if (failure.kind === "password_required") {
        onPasswordRequired();
      } else {
        setErrorKey(failure.messageKey);
      }
    } finally {
      setIsSending(false);
    }
  };

  const clearError = (): void => setErrorKey(null);

  return {
    isSent,
    digits,
    setDigits,
    clearDigits: (): void => setDigits(emptyDigits()),
    /** What was typed and what was said about the letter. */
    reset: (): void => {
      setDigits(emptyDigits());
      clearError();
    },
    resendAt,
    errorKey,
    clearError,
    isSending,
    request,
  };
};

export type DeletionCodeState = ReturnType<typeof useDeletionCode>;
