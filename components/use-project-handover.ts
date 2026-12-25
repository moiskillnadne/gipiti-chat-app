"use client";

import { useEffect, useRef } from "react";

import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { writeInputDraft } from "@/lib/chat/input-draft";
import { takeProjectHandover } from "@/lib/chat/project-handover";

type UseProjectHandoverOptions = {
  chatId: string;
  /** The page was loaded with no messages. */
  isNewChat: boolean;
  send: (message: OutgoingMessage) => Promise<void>;
  setInput: (value: string) => void;
};

/** Sends, once, the message a project page handed over to this chat. */
export const useProjectHandover = ({
  chatId,
  isNewChat,
  send,
  setInput,
}: UseProjectHandoverOptions): void => {
  const latestRef = useRef({ isNewChat, send, setInput });
  latestRef.current = { isNewChat, send, setInput };

  // Runs after the composer's own effects, which restore the saved draft: the
  // draft is the message being sent, so it is emptied here.
  useEffect(() => {
    const handover = takeProjectHandover(chatId);
    if (!handover) {
      return;
    }
    writeInputDraft(chatId, "");
    latestRef.current.setInput("");
    if (latestRef.current.isNewChat) {
      latestRef.current.send({ role: "user", parts: handover.parts });
    }
  }, [chatId]);
};
