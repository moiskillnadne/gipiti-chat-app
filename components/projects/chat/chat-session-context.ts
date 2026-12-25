"use client";

import { createContext, useContext } from "react";

import { buildChatPath } from "./address";
import type { SendWatcher } from "./watch-send";

export type ChatSession = SendWatcher & {
  sendStarted: () => void;
  /** Puts the chat's address in the bar, without a navigation. */
  showChatAddress: (chatId: string) => void;
};

export const showPlainChatAddress = (chatId: string): void => {
  window.history.replaceState({}, "", buildChatPath(chatId, null));
};

/** Without the redesign's provider a send changes only the address, as before. */
export const ChatSessionContext = createContext<ChatSession>({
  sendStarted: () => {
    // Nothing follows the send.
  },
  sendAccepted: () => {
    // Nothing follows the send.
  },
  sendFailed: () => Promise.resolve(),
  showChatAddress: showPlainChatAddress,
});

export const useChatSession = (): ChatSession => useContext(ChatSessionContext);
