"use client";

import { useRouter } from "next/navigation";
import { type Dispatch, type SetStateAction, useCallback, useRef } from "react";
import { buildChatPath } from "@/components/projects/chat/address";
import { toast } from "@/components/toast";
import { useModel } from "@/contexts/model-context";
import { useProject } from "@/contexts/project-context";
import { decideModelChoice } from "@/lib/chat/chat-model";
import { stashComposerAttachments } from "@/lib/chat/composer-handoff";
import { moveInputDraft } from "@/lib/chat/input-draft";
import { dropLandingDraft } from "@/lib/chat/landing-draft";
import { writeChatModelCookie } from "@/lib/chat/model-cookies";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import { useComposerAttachments } from "./use-composer-attachments";

type ModelSwitch = {
  /** The composer's attachments, which a switch hands over to the new chat. */
  attachments: Attachment[];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  /** Set by the composer while a file is still uploading. */
  uploadsPendingRef: { current: boolean };
  /** For the model selector. */
  onSelectModel: (modelId: string) => void;
};

/**
 * What picking a model in the selector does. In a chat with its own model the
 * pick opens a new empty chat on that model and the unsent composer content
 * moves there; otherwise the model just changes. A switch that opens a new
 * chat waits for uploads in flight: their files would be lost on the way.
 */
export const useModelSwitch = (chatId: string): ModelSwitch => {
  const [attachments, setAttachments, uploadsPendingRef] =
    useComposerAttachments(chatId);
  const router = useRouter();
  const t = useTranslations("chat");
  const { currentModelId, isModelLocked, selectModel } = useModel();
  // The new chat stays in the project of the one it came from.
  const { currentProjectId: carriedProjectId } = useProject();

  // Read through a ref so the callback stays the same while the user types:
  // the memoised composer would otherwise re-render on every attachment change.
  const latestRef = useRef({
    chatId,
    attachments,
    currentModelId,
    isModelLocked,
    selectModel,
    carriedProjectId,
  });
  latestRef.current = {
    chatId,
    attachments,
    currentModelId,
    isModelLocked,
    selectModel,
    carriedProjectId,
  };

  const onSelectModel = useCallback(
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
      if (uploadsPendingRef.current) {
        toast({ type: "error", description: t("modelSwitchUploadPending") });
        return;
      }
      const newChatId = generateUUID();
      // A leftover home page draft must not fill the new chat, nor bring its
      // model back over the one just picked.
      dropLandingDraft();
      moveInputDraft(latest.chatId, newChatId);
      stashComposerAttachments(newChatId, latest.attachments);
      // Written before the navigation: the new chat reads it on the server.
      writeChatModelCookie(modelId);
      router.push(buildChatPath(newChatId, latest.carriedProjectId));
    },
    [router, t, uploadsPendingRef]
  );

  return { attachments, setAttachments, uploadsPendingRef, onSelectModel };
};
