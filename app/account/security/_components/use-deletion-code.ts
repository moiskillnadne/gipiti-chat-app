"use client";

import { useState } from "react";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import { describeCodeRequestFailure } from "../_lib/account-deletion";
import {
  type DeletionLetter,
  type DeletionLetterEvent,
  toDeletionLetter,
} from "../_lib/deletion-letter";
import { CODE_LENGTH } from "../_lib/set-password";

const emptyDigits = (): string[] => new Array<string>(CODE_LENGTH).fill("");

/** The mailed code of an account without a password. */
export const useDeletionCode = ({
  onPasswordRequired,
  onSessionLost,
}: {
  onPasswordRequired: () => void;
  onSessionLost: () => Promise<boolean>;
}) => {
  const [letter, setLetter] = useState<DeletionLetter>("none");
  const [digits, setDigits] = useState(emptyDigits);
  const [resendAt, setResendAt] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const note = (event: DeletionLetterEvent): void =>
    setLetter((current) => toDeletionLetter(current, event));

  const startTimer = (seconds: number): void =>
    setResendAt(Date.now() + seconds * 1000);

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
      note("sent");
      startTimer(60);
    } catch (error) {
      const failure = describeCodeRequestFailure(error);
      if (failure.kind === "wait") {
        note("wait");
        startTimer(failure.seconds);
      } else if (failure.kind === "session_lost") {
        await onSessionLost();
      } else if (failure.kind === "password_required") {
        onPasswordRequired();
      } else {
        if (getApiErrorCode(error) === "SERVICE_UNAVAILABLE") {
          note("send_failed");
          setResendAt(0);
        }
        setErrorKey(failure.messageKey);
      }
    } finally {
      setIsSending(false);
    }
  };

  const clearError = (): void => setErrorKey(null);

  return {
    letter,
    digits,
    setDigits,
    clearDigits: (): void => setDigits(emptyDigits()),
    /** What was typed and what was said about the letter. */
    reset: (): void => {
      note("closed");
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
