"use client";

import { createContext, useContext } from "react";

export type QuestionsContextValue = {
  pendingMessageId: string | null;
  isCardShown: boolean;
  /** Not while a dictation or an upload keeps the card away. */
  canOpen: boolean;
  open: () => void;
};

/**
 * Reaches the rows past the memo of the messages. The value must change only
 * with the pending card, never on a tick of the stream.
 */
export const QuestionsContext = createContext<QuestionsContextValue>({
  pendingMessageId: null,
  isCardShown: false,
  canOpen: false,
  open: () => {
    // No card outside a chat.
  },
});

export const useQuestionsState = (): QuestionsContextValue =>
  useContext(QuestionsContext);
