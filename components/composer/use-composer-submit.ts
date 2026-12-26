"use client";

import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
} from "react";
import { toast } from "sonner";
import { useWindowSize } from "usehooks-ts";

import type { OutgoingMessage } from "@/components/chat-send-recovery";
import { useChatSession } from "@/components/projects/chat/chat-session-context";
import {
  getTooLongMessageParams,
  isChatMessageTooLong,
} from "@/lib/chat/message-limits";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";

type UseComposerSubmitOptions = {
  chatId: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  sendMessage: (message: OutgoingMessage) => Promise<void>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  resetHeight: () => void;
  /** The model is answering. */
  isStreaming: boolean;
  /** A file is still uploading. */
  hasPendingUploads: boolean;
  /** What a send does to the address; by default it becomes the chat's. */
  showChatAddress?: (chatId: string) => void;
};

type UseComposerSubmit = {
  /**
   * Sends the composer's content, or says why it cannot. The voice hook keeps
   * the latest copy, so after a dictation `input` already holds the text.
   */
  submit: () => void;
};

/** Sending the composer's text and attachments as a user message. */
export const useComposerSubmit = ({
  chatId,
  input,
  setInput,
  attachments,
  setAttachments,
  sendMessage,
  textareaRef,
  resetHeight,
  isStreaming,
  hasPendingUploads,
  showChatAddress,
}: UseComposerSubmitOptions): UseComposerSubmit => {
  const tCommon = useTranslations("common.toasts");
  const tInput = useTranslations("chat.input");
  const { width } = useWindowSize();
  const session = useChatSession();
  const showAddress = showChatAddress ?? session.showChatAddress;

  const submitForm = useCallback(() => {
    // Refused here, not by the server: the text stays in the composer.
    if (isChatMessageTooLong(input)) {
      toast.error(tInput("tooLong", getTooLongMessageParams(input)));
      return;
    }

    showAddress(chatId);

    sendMessage({
      role: "user",
      parts: [
        ...attachments.map((attachment) => ({
          type: "file" as const,
          url: attachment.url,
          // `filename` is the AI SDK field the UI and model read; `name` is
          // kept for the server-side text/docx inliners and older readers.
          filename: attachment.name,
          name: attachment.name,
          size: attachment.size,
          mediaType: attachment.contentType,
        })),
        {
          type: "text",
          text: input,
        },
      ],
    });

    setAttachments([]);
    resetHeight();
    setInput("");

    if (width && width > 768) {
      textareaRef.current?.focus();
    } else {
      // A phone's keyboard closes, and the field goes back to rest.
      textareaRef.current?.blur();
    }
  }, [
    input,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    width,
    chatId,
    showAddress,
    resetHeight,
    textareaRef,
    tInput,
  ]);

  // The one guard of every way to send: the button, Enter and a dictation.
  // It refuses what the disabled ↑ refuses, and the text stays.
  const submit = useCallback(() => {
    if (!input.trim()) {
      return;
    }
    if (isStreaming) {
      toast.error(tCommon("waitForResponse"));
      return;
    }
    if (hasPendingUploads) {
      toast.error(tInput("waitForUpload"));
      return;
    }
    submitForm();
  }, [hasPendingUploads, input, isStreaming, submitForm, tCommon, tInput]);

  return { submit };
};
