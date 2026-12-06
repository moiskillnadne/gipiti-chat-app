"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef } from "react";
import { useModel } from "@/contexts/model-context";
import { decideModelChoice } from "@/lib/chat/chat-model";
import { stashComposerAttachments } from "@/lib/chat/composer-handoff";
import { moveInputDraft } from "@/lib/chat/input-draft";
import { writeChatModelCookie } from "@/lib/chat/model-cookies";
import type { Attachment } from "@/lib/types";
import { generateUUID } from "@/lib/utils";

type UseModelSwitchParams = {
  chatId: string;
  attachments: Attachment[];
};

/**
 * What picking a model in the selector does. In a chat with its own model the
 * pick opens a new empty chat on that model and the unsent composer content
 * moves there; otherwise the model just changes.
 */
export const useModelSwitch = ({
  chatId,
  attachments,
}: UseModelSwitchParams): ((modelId: string) => void) => {
  const router = useRouter();
  const { currentModelId, isModelLocked, selectModel } = useModel();

  // Read through a ref so the callback stays the same while the user types:
  // the memoised header would otherwise re-render on every attachment change.
  const latestRef = useRef({
    chatId,
    attachments,
    currentModelId,
    isModelLocked,
    selectModel,
  });
  latestRef.current = {
    chatId,
    attachments,
    currentModelId,
    isModelLocked,
    selectModel,
  };

  return useCallback(
    (modelId: string): void => {
      const latest = latestRef.current;
      const choice = decideModelChoice({
        chosenModelId: modelId,
        currentModelId: latest.currentModelId,
        isModelLocked: latest.isModelLocked,
      });
      if (choice === "none") {
        return;
      }
      if (choice === "select") {
        latest.selectModel(modelId);
        return;
      }
      const newChatId = generateUUID();
      moveInputDraft(latest.chatId, newChatId);
      stashComposerAttachments(newChatId, latest.attachments);
      // Written before the navigation: the new chat reads it on the server.
      writeChatModelCookie(modelId);
      router.push(`/chat/${newChatId}`);
    },
    [router]
  );
};
