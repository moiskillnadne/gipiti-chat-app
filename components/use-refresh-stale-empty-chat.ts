"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  clearChatSentMarker,
  hasChatSentMarker,
  markChatSent,
} from "@/lib/chat/sent-chat-marker";

/**
 * A chat page that was loaded with no messages and then sent a turn comes back
 * from the router cache (back or forward) with its old, empty data. This asks
 * the server again; the pages give the stored chat another key than the empty
 * one, so `useChat` remounts with the messages and the chat gets its model lock.
 */
export const useRefreshStaleEmptyChat = (
  chatId: string,
  initialMessageCount: number,
  messageCount: number
): void => {
  const router = useRouter();
  const wasLoadedEmpty = initialMessageCount === 0;

  useEffect(() => {
    if (wasLoadedEmpty && messageCount > 0) {
      markChatSent(chatId);
    }
  }, [chatId, wasLoadedEmpty, messageCount]);

  useEffect(() => {
    if (!hasChatSentMarker(chatId)) {
      return;
    }
    // Once per visit: a chat that is still empty on the server must not loop.
    clearChatSentMarker(chatId);
    if (wasLoadedEmpty) {
      router.refresh();
    }
  }, [chatId, wasLoadedEmpty, router]);
};
