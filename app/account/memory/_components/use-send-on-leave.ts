"use client";

import { useEffect } from "react";

import { undoToast } from "@/components/memory/hooks/memory-stores";

/**
 * A forget that still waits for its undo leaves with the screen. Another view
 * of the same page is leaving too: each memory is mounted under its own key.
 */
export const useSendOnLeave = (): void => {
  useEffect(() => {
    const send = (): void => {
      undoToast.commit();
    };
    // A hidden tab may be closed with no further event: the undo is given up.
    const sendWhenHidden = (): void => {
      if (document.visibilityState === "hidden") {
        send();
      }
    };
    window.addEventListener("pagehide", send);
    document.addEventListener("visibilitychange", sendWhenHidden);

    return () => {
      window.removeEventListener("pagehide", send);
      document.removeEventListener("visibilitychange", sendWhenHidden);
      send();
    };
  }, []);
};
