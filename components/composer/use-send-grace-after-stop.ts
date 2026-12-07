"use client";

import { useCallback, useEffect, useRef } from "react";

import { isInSendGrace, SEND_GRACE_AFTER_STOP_MS } from "./send-grace";

/**
 * Returns a check for the send button's click handler: true for a short time
 * after `isStreaming` went from true to false (the stop button turned into
 * send under the user's finger).
 */
export const useSendGraceAfterStop = (
  isStreaming: boolean
): (() => boolean) => {
  const wasStreamingRef = useRef(isStreaming);
  const readyAtMsRef = useRef(0);

  useEffect(() => {
    if (wasStreamingRef.current && !isStreaming) {
      readyAtMsRef.current = performance.now() + SEND_GRACE_AFTER_STOP_MS;
    }
    wasStreamingRef.current = isStreaming;
  }, [isStreaming]);

  return useCallback(
    () => isInSendGrace(performance.now(), readyAtMsRef.current),
    []
  );
};
