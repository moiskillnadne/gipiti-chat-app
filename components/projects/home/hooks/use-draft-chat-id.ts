import { useEffect, useState } from "react";

import { readDraftChatId } from "@/lib/chat/project-handover";
import { generateUUID } from "@/lib/utils";

/**
 * The id of the chat the composer would start. Made in the browser and kept for
 * the tab: a refresh of the page neither remounts the composer nor drops text.
 * `null` until the browser has it.
 */
export const useDraftChatId = (projectId: string): string | null => {
  const [chatId, setChatId] = useState<string | null>(null);

  useEffect(() => {
    setChatId(readDraftChatId(projectId, generateUUID));
  }, [projectId]);

  return chatId;
};
