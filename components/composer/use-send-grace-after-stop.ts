"use client";

import { useCallback, useLayoutEffect, useRef } from "react";

import {
  createSendGraceState,
  isInSendGrace,
  withStopRequested,
  withStreamingChange,
} from "./send-grace";

type SendGraceAfterStop = {
  /** For the send button's click handler: true while the click must be ignored. */
  isInSendGrace: () => boolean;
  /** For the stop button's click handler, before it stops the answer. */
  noteStopRequested: () => void;
};

/**
 * Guards the send button for a short time after the stop button turned into
 * send under the user's finger. Only a stop the user pressed counts: an answer
 * that ended by itself or failed leaves send open.
 */
export const useSendGraceAfterStop = (
  isStreaming: boolean
): SendGraceAfterStop => {
  const stateRef = useRef(createSendGraceState(isStreaming));

  // A layout effect, so the grace is in place before the new send button can
  // take a click: a passive effect may run after the browser painted it.
  useLayoutEffect(() => {
    stateRef.current = withStreamingChange(
      stateRef.current,
      isStreaming,
      performance.now()
    );
  }, [isStreaming]);

  const noteStopRequested = useCallback(() => {
    stateRef.current = withStopRequested(stateRef.current);
  }, []);

  const isInGrace = useCallback(
    () => isInSendGrace(performance.now(), stateRef.current.readyAtMs),
    []
  );

  return { isInSendGrace: isInGrace, noteStopRequested };
};
