"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import {
  getVoiceErrorMessage,
  isUnverifiedEmailError,
} from "@/client/shared/api/voice-error-message";
import { useVerifyEmailAction } from "@/components/email-verification/use-verify-email-action";
import { useTranslations } from "@/lib/i18n/translate";
import { classifyMicrophoneError } from "./voice-device-error";
import type { VoiceDictationError } from "./voice-dictation-error";

const MICROPHONE_MESSAGE_KEYS = {
  permission_denied: "errorPermissionDenied",
  no_device: "errorNoDevice",
  device_busy: "errorDeviceBusy",
  unknown: "errorDeviceFailed",
} as const;

// One toast however often the mic is pressed, with time to reach its button.
const VERIFY_EMAIL_TOAST_ID = "voice-verify-email";
const VERIFY_EMAIL_TOAST_DURATION_MS = 10_000;

/** Tells the user why a dictation failed (the run's summary is logged elsewhere). */
export const useVoiceFailureToast = (): ((
  failure: VoiceDictationError
) => void) => {
  const tVoice = useTranslations("chat.input.voice");
  const tErrors = useTranslations("errors");
  const verifyEmail = useVerifyEmailAction();

  return useCallback(
    (failure: VoiceDictationError) => {
      if (failure.kind === "session") {
        const message = getVoiceErrorMessage(failure.cause);
        if (!message) {
          return;
        }
        const text = tErrors(message.key, message.values);
        if (isUnverifiedEmailError(failure.cause)) {
          toast.error(text, {
            id: VERIFY_EMAIL_TOAST_ID,
            duration: VERIFY_EMAIL_TOAST_DURATION_MS,
            action: {
              label: tVoice("verifyEmailAction"),
              onClick: verifyEmail,
            },
          });
          return;
        }
        toast.error(text);
        return;
      }
      if (failure.kind === "microphone") {
        const failureType = classifyMicrophoneError(failure.cause);
        toast.error(tVoice(MICROPHONE_MESSAGE_KEYS[failureType]));
        return;
      }
      toast.error(tVoice("errorRecognitionFailed"));
    },
    [tErrors, tVoice, verifyEmail]
  );
};
