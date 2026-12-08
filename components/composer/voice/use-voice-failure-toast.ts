"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import { getVoiceErrorMessage } from "@/client/shared/api/voice-error-message";
import { useTranslations } from "@/lib/i18n/translate";
import { classifyMicrophoneError } from "./voice-device-error";
import type { VoiceDictationError } from "./voice-dictation-error";

const MICROPHONE_MESSAGE_KEYS = {
  permission_denied: "errorPermissionDenied",
  no_device: "errorNoDevice",
  device_busy: "errorDeviceBusy",
  unknown: "errorDeviceFailed",
} as const;

/** Tells the user why a dictation failed (the run's summary is logged elsewhere). */
export const useVoiceFailureToast = (): ((
  failure: VoiceDictationError
) => void) => {
  const tVoice = useTranslations("chat.input.voice");
  const tErrors = useTranslations("errors");

  return useCallback(
    (failure: VoiceDictationError) => {
      if (failure.kind === "session") {
        const message = getVoiceErrorMessage(failure.cause);
        if (message) {
          toast.error(tErrors(message.key, message.values));
        }
        return;
      }
      if (failure.kind === "microphone") {
        const failureType = classifyMicrophoneError(failure.cause);
        toast.error(tVoice(MICROPHONE_MESSAGE_KEYS[failureType]));
        return;
      }
      toast.error(tVoice("errorRecognitionFailed"));
    },
    [tErrors, tVoice]
  );
};
