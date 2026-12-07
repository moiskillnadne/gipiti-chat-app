"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import { getVoiceErrorMessage } from "@/client/shared/api/voice-error-message";
import { clientLog } from "@/lib/client-logger";
import { useTranslations } from "@/lib/i18n/translate";
import { classifyMicrophoneError } from "./voice-device-error";
import {
  describeErrorForLog,
  type VoiceDictationError,
} from "./voice-dictation-error";

const MICROPHONE_MESSAGE_KEYS = {
  permission_denied: "errorPermissionDenied",
  no_device: "errorNoDevice",
  device_busy: "errorDeviceBusy",
  unknown: "errorDeviceFailed",
} as const;

/** Logs a failed dictation (no token, no transcript) and tells the user why. */
export const useVoiceFailureToast = (): ((
  failure: VoiceDictationError
) => void) => {
  const tVoice = useTranslations("chat.input.voice");
  const tErrors = useTranslations("errors");

  return useCallback(
    (failure: VoiceDictationError) => {
      clientLog.error("Voice dictation failed", {
        kind: failure.kind,
        ...describeErrorForLog(failure.cause),
      });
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
