"use client";

import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  clearComposerAttachments,
  peekComposerAttachments,
} from "@/lib/chat/composer-handoff";
import type { Attachment } from "@/lib/types";

/**
 * The composer's attachments. A chat opened by a model switch starts with the
 * ones the previous chat handed over; the entry is peeked in the initialiser
 * (React runs it twice in development) and cleared in an effect. The third
 * value is set by the composer while a file is still uploading.
 */
export const useComposerAttachments = (
  chatId: string
): [
  Attachment[],
  Dispatch<SetStateAction<Attachment[]>>,
  { current: boolean },
] => {
  const [attachments, setAttachments] = useState<Attachment[]>(() =>
    peekComposerAttachments(chatId)
  );

  const uploadsPendingRef = useRef(false);

  useEffect(() => {
    clearComposerAttachments(chatId);
  }, [chatId]);

  return [attachments, setAttachments, uploadsPendingRef];
};
