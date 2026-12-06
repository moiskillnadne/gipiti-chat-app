"use client";

import { useEffect } from "react";
import type { ChatMessage } from "@/lib/types";

export type UseAutoResumeParams = {
  autoResume: boolean;
  initialMessages: ChatMessage[];
  /** Looks for the answer to the last user message (see `useChatReconnect`). */
  startMountResume: () => void;
};

/**
 * A chat opened on a user message with no answer: ask the server for it. What
 * comes back (a live stream, the finished answer, nothing yet) is handled by
 * the reconnect, which names the user's message in the request.
 */
export function useAutoResume({
  autoResume,
  initialMessages,
  startMountResume,
}: UseAutoResumeParams) {
  // Once per mount: a later change of the props must not start another look.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!autoResume) {
      return;
    }

    if (initialMessages.at(-1)?.role === "user") {
      startMountResume();
    }
  }, []);
}
