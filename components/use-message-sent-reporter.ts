"use client";

import { useCallback, useRef } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { buildMessageSentProps } from "@/client/shared/analytics/build-message-sent-props";
import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useModel } from "@/contexts/model-context";

/**
 * A stable callback that reports `message_sent` for a new user message. The
 * model is read through a ref: the composer is memoised without looking at its
 * send callback, so a closure over the model would go stale after a pick.
 */
export const useMessageSentReporter = (): ((
  message: OutgoingMessage,
  wasChatEmpty: boolean
) => void) => {
  const { currentModelId } = useModel();
  const modelIdRef = useRef(currentModelId);
  modelIdRef.current = currentModelId;

  return useCallback((message: OutgoingMessage, wasChatEmpty: boolean) => {
    track(
      "message_sent",
      buildMessageSentProps({
        modelId: modelIdRef.current,
        parts: message.parts,
        wasChatEmpty,
      })
    );
  }, []);
};
