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
};

type UseComposerSubmit = {
  /** The form's submit: refuses while the model is answering. */
  submitFromForm: () => void;
  /** After a dictation: sends the merged `input`, or says why it cannot. */
  sendAfterDictation: () => void;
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
}: UseComposerSubmitOptions): UseComposerSubmit => {
  const tCommon = useTranslations("common.toasts");
  const tInput = useTranslations("chat.input");
  const { width } = useWindowSize();

  const submitForm = useCallback(() => {
    // Refused here, not by the server: the text stays in the composer.
    if (isChatMessageTooLong(input)) {
      toast.error(tInput("tooLong", getTooLongMessageParams(input)));
      return;
    }

    window.history.replaceState({}, "", `/chat/${chatId}`);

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
    }
  }, [
    input,
    setInput,
    attachments,
    sendMessage,
    setAttachments,
    width,
    chatId,
    resetHeight,
    textareaRef,
    tInput,
  ]);

  const submitFromForm = useCallback(() => {
    if (isStreaming) {
      toast.error(tCommon("waitForResponse"));
      return;
    }
    submitForm();
  }, [isStreaming, submitForm, tCommon]);

  // The voice hook keeps the latest copy of this function, so it runs with the
  // `input` that already holds the dictated text.
  const sendAfterDictation = useCallback(() => {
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

  return { submitFromForm, sendAfterDictation };
};
