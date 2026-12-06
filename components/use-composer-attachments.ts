"use client";

import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import {
  clearComposerAttachments,
  peekComposerAttachments,
} from "@/lib/chat/composer-handoff";
import type { Attachment } from "@/lib/types";

/**
 * The composer's attachments. A chat opened by a model switch starts with the
 * ones the previous chat handed over; the entry is peeked in the initialiser
 * (React runs it twice in development) and cleared in an effect.
 */
export const useComposerAttachments = (
  chatId: string
): [Attachment[], Dispatch<SetStateAction<Attachment[]>>] => {
  const [attachments, setAttachments] = useState<Attachment[]>(() =>
    peekComposerAttachments(chatId)
  );

  useEffect(() => {
    clearComposerAttachments(chatId);
  }, [chatId]);

  return [attachments, setAttachments];
};
