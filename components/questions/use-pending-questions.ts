"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { useCallback, useMemo, useState } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { findPendingQuestions } from "@/lib/chat/ask-user";
import type { ChatMessage } from "@/lib/types";

import type { AnswersState } from "./answers-state";
import {
  isAskingEligible,
  type QuestionsChoice,
  resolveIsOpen,
} from "./pending-questions-state";
import type { QuestionsContextValue } from "./questions-context";
import type { ComposerBlock, ComposerQuestions } from "./questions-types";

type UsePendingQuestionsOptions = {
  messages: ChatMessage[];
  status: UseChatHelpers<ChatMessage>["status"];
  isReadonly: boolean;
  /** A reconnect is active or the error row is shown. */
  isBusy: boolean;
  hasDraft: boolean;
};

type UsePendingQuestions = {
  /** For the composer; null when nothing waits. */
  composerQuestions: ComposerQuestions | null;
  /** For the rows in the transcript. */
  rowState: QuestionsContextValue;
};

/** Whether the last answer's questions wait, and whether their card is open. */
export const usePendingQuestions = ({
  messages,
  status,
  isReadonly,
  isBusy,
  hasDraft,
}: UsePendingQuestionsOptions): UsePendingQuestions => {
  const isEligible = isAskingEligible({ status, isReadonly, isBusy });
  const lastMessage = messages.at(-1);
  const pending = useMemo(
    () =>
      isEligible && lastMessage ? findPendingQuestions([lastMessage]) : null,
    [isEligible, lastMessage]
  );
  const [choice, setChoice] = useState<QuestionsChoice | null>(null);
  // Reported by the composer.
  const [block, setBlock] = useState<ComposerBlock>("none");
  // What was answered on a card that was closed, by message.
  const [savedAnswers] = useState(() => new Map<string, AnswersState>());

  const messageId = pending?.messageId ?? null;
  const questionCount = pending?.input.questions.length ?? 0;
  const isOpen = resolveIsOpen({
    pendingMessageId: messageId,
    choice,
    hasDraft,
  });
  // A draft closes the card for good: clearing or sending it must not bring the
  // card up. Set while rendering, so that the card never flashes.
  if (messageId && hasDraft && choice?.messageId !== messageId) {
    setChoice({ messageId, isOpen: false });
  }

  const open = useCallback(() => {
    if (messageId) {
      setChoice({ messageId, isOpen: true });
    }
  }, [messageId]);
  const close = useCallback(() => {
    if (messageId) {
      setChoice({ messageId, isOpen: false });
    }
  }, [messageId]);
  const dismiss = useCallback(() => {
    close();
    track("questions_dismissed", { questionCount });
  }, [close, questionCount]);

  const composerQuestions = useMemo(
    () =>
      pending
        ? {
            messageId: pending.messageId,
            input: pending.input,
            isOpen,
            savedAnswers: savedAnswers.get(pending.messageId),
            onAnswersChange: (answers: AnswersState) => {
              savedAnswers.set(pending.messageId, answers);
            },
            // After a failed send the text returns to the composer, which the
            // card must not cover.
            onSubmitted: close,
            onDismiss: dismiss,
            onBlockChange: setBlock,
          }
        : null,
    [pending, isOpen, savedAnswers, close, dismiss]
  );

  const isCardShown = isOpen && block === "none";
  const canOpen = block !== "work";
  const rowState = useMemo(
    () => ({ pendingMessageId: messageId, isCardShown, canOpen, open }),
    [messageId, isCardShown, canOpen, open]
  );

  return { composerQuestions, rowState };
};
