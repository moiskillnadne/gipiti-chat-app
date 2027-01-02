"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { getApiErrorMessageKey } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  getTooLongMessageParams,
  isChatMessageTooLong,
} from "@/lib/chat/message-limits";
import { useTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import { getTextFromMessage } from "@/lib/utils";
import { canEditProceedAfterDeleteError } from "./message-edit-errors";
import { useReportPaywallBusy } from "./paywall/paywall-context";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

export type MessageEditorProps = {
  chatId: string;
  message: ChatMessage;
  setMode: Dispatch<SetStateAction<"view" | "edit">>;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
};

export function MessageEditor({
  chatId,
  message,
  setMode,
  setMessages,
  regenerate,
}: MessageEditorProps) {
  const t = useTranslations("common.toasts");
  const tErrors = useTranslations("errors");
  const tMessages = useTranslations("chat.messages");
  const tInput = useTranslations("chat.input");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const [draftContent, setDraftContent] = useState<string>(
    getTextFromMessage(message)
  );
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The payment window must not open over an edit.
  useReportPaywallBusy(true);

  const adjustHeight = useCallback(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight + 2}px`;
    }
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      adjustHeight();
    }
  }, [adjustHeight]);

  // Move focus into the editor on open (caret at the end) and hand it back to
  // whatever opened it (the message's Edit button) once the editor closes.
  // The ref keeps the opener across Strict Mode's effect re-run, when the
  // textarea already holds focus.
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    const { activeElement } = document;
    if (
      !openerRef.current &&
      activeElement instanceof HTMLElement &&
      activeElement !== textarea
    ) {
      openerRef.current = activeElement;
    }
    textarea?.focus();
    textarea?.setSelectionRange(textarea.value.length, textarea.value.length);

    return () => {
      const hasFocusDropped =
        !document.activeElement || document.activeElement === document.body;
      if (hasFocusDropped && openerRef.current?.isConnected) {
        openerRef.current.focus();
      }
    };
  }, []);

  // Replaces the edited message and everything after it, then asks again.
  const proceed = () => {
    setMessages((messages) => {
      const index = messages.findIndex((m) => m.id === message.id);

      if (index !== -1) {
        const updatedMessage: ChatMessage = {
          ...message,
          parts: [{ type: "text", text: draftContent }],
        };

        return [...messages.slice(0, index), updatedMessage];
      }

      return messages;
    });

    setMode("view");
    regenerate();
  };

  const handleInput = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraftContent(event.target.value);
    adjustHeight();
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <Textarea
        className="ym-disable-keys w-full resize-none overflow-hidden rounded-xl bg-transparent text-base! outline-hidden"
        data-testid="message-editor"
        onChange={handleInput}
        ref={textareaRef}
        value={draftContent}
      />

      <div className="flex flex-row justify-end gap-2">
        <Button
          className="h-fit px-3 py-2"
          onClick={() => {
            setMode("view");
          }}
          variant="outline"
        >
          {tMessages("editCancel")}
        </Button>
        <Button
          className="h-fit px-3 py-2"
          data-testid="message-editor-send-button"
          disabled={isSubmitting}
          onClick={async () => {
            // Before the delete: a text the server refuses must not cost the
            // user the stored message and the answers after it.
            if (isChatMessageTooLong(draftContent)) {
              toast.error(
                tInput("tooLong", getTooLongMessageParams(draftContent))
              );
              return;
            }
            setIsSubmitting(true);

            try {
              // 204 also when the message is already gone, and a 404 (no such
              // chat row yet, or it was deleted elsewhere) means there is
              // nothing to delete either: the edit goes on, and the resend
              // creates the chat. The turn checks ownership again.
              await api.chats.messages.removeFrom({
                params: { chatId },
                query: { fromMessageId: message.id },
              });
            } catch (error) {
              if (canEditProceedAfterDeleteError(error)) {
                proceed();
                return;
              }
              // Keep the editor open so the user does not lose the draft.
              const errorKey = getApiErrorMessageKey(error);
              toast.error(t("messageEditFailed"), {
                description: errorKey ? tErrors(errorKey) : undefined,
              });
              setIsSubmitting(false);
              return;
            }

            proceed();
          }}
          variant="default"
        >
          {isSubmitting ? (
            <span key="sending">{tMessages("editSending")}</span>
          ) : (
            <span key="send">{tMessages("editSend")}</span>
          )}
        </Button>
      </div>
    </div>
  );
}
