"use client";

import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";

import {
  extractAttachments,
  extractMessageText,
  type OutgoingMessage,
} from "@/components/chat-send-recovery";
import { writeInputDraft } from "@/lib/chat/input-draft";
import {
  type ProjectHandover,
  takeProjectHandover,
} from "@/lib/chat/project-handover";
import type { Attachment } from "@/lib/types";

type ProjectHandoverPorts = {
  chatId: string;
  /** The page was loaded with no messages. */
  isNewChat: boolean;
  send: (message: OutgoingMessage) => Promise<void>;
  setInput: Dispatch<SetStateAction<string>>;
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
};

/**
 * A new chat sends the message; its draft is that message, so it is emptied.
 * A chat that has messages already sends nothing and loses nothing: the
 * content waits in its composer.
 */
export const applyProjectHandover = (
  { parts }: ProjectHandover,
  { chatId, isNewChat, send, setInput, setAttachments }: ProjectHandoverPorts
): void => {
  if (!isNewChat) {
    setInput((current) => current || extractMessageText(parts));
    setAttachments((current) =>
      current.length > 0 ? current : extractAttachments(parts)
    );
    return;
  }
  writeInputDraft(chatId, "");
  setInput("");
  send({ role: "user", parts });
};

/** Sends, once, the message a project page handed over to this chat. */
export const useProjectHandover = (ports: ProjectHandoverPorts): void => {
  const latestRef = useRef(ports);
  latestRef.current = ports;
  const { chatId } = ports;

  // Runs after the composer's own effects, which restore the saved draft.
  useEffect(() => {
    const handover = takeProjectHandover(chatId);
    if (handover) {
      applyProjectHandover(handover, latestRef.current);
    }
  }, [chatId]);
};
