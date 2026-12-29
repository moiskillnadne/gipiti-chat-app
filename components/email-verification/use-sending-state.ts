"use client";

import { useEffect, useRef, useState } from "react";
import type { VerifyEmailOutcome } from "./verify-email-action";

type SendingState = {
  /** The code is being sent, or the page where it is entered is opening. */
  isSending: boolean;
  send: () => Promise<void>;
};

/**
 * The waiting state of a "confirm email" button that stays on screen until the
 * page opens. A failed send ends it. After a successful one it ends when the
 * screen is left (unmounted, or hidden and kept for the Back button), and
 * `onLeave` closes what held the button.
 */
export const useSendingState = (
  verifyEmail: () => Promise<VerifyEmailOutcome>,
  onLeave: () => void
): SendingState => {
  const [isSending, setIsSending] = useState(false);
  const isPageOpeningRef = useRef(false);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;

  useEffect(
    () => () => {
      if (isPageOpeningRef.current) {
        isPageOpeningRef.current = false;
        setIsSending(false);
        onLeaveRef.current();
      }
    },
    []
  );

  const send = async (): Promise<void> => {
    setIsSending(true);
    // Never rejects: a failure is an outcome, already shown to the user.
    const outcome = await verifyEmail();
    if (outcome === "opened") {
      isPageOpeningRef.current = true;
    } else if (outcome === "failed") {
      setIsSending(false);
    }
  };

  return { isSending, send };
};
