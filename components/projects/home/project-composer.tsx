"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ProjectDto } from "@/client/shared/api/types";
import { MultimodalInput } from "@/components/multimodal-input";
import { useComposerAttachments } from "@/components/use-composer-attachments";
import { useModel } from "@/contexts/model-context";
import { readDefaultChatModelId } from "@/lib/chat/initial-model-settings";
import { readBrowserCookie } from "@/lib/chat/model-cookies";
import { dropProjectHandover } from "@/lib/chat/project-handover";
import { useTranslations } from "@/lib/i18n/translate";

import { useProjectSend } from "./hooks/use-project-send";
import { ProjectComposerScope } from "./project-composer-scope";

type ProjectComposerProps = {
  project: ProjectDto;
  chatId: string;
  isVoiceInputEnabled: boolean;
};

const ignoreStop = (): void => {
  // Nothing is generated on this page.
};

/** The chat composer, whose send opens a new chat of the project. */
export function ProjectComposer({
  project,
  chatId,
  isVoiceInputEnabled,
}: ProjectComposerProps) {
  const t = useTranslations("projects.home");
  const tChat = useTranslations("chat");
  const router = useRouter();
  const { selectModel, currentModelId } = useModel();
  const [input, setInput] = useState("");
  const [attachments, setAttachments, uploadsPendingRef] =
    useComposerAttachments(chatId);
  const { isOpening, send } = useProjectSend({
    projectId: project.id,
    draftChatId: chatId,
    setInput,
    setAttachments,
  });
  useEffect(() => {
    // Back on the page: a message that never left must not send itself later.
    dropProjectHandover(project.id);
    // The router may bring the page from its cache with an earlier choice; the
    // cookies hold the current model and its settings.
    selectModel(readDefaultChatModelId(readBrowserCookie));
  }, [project.id, selectModel]);
  const onSelectModel = useCallback(
    (modelId: string): void => {
      if (modelId !== currentModelId) {
        selectModel(modelId);
      }
    },
    [currentModelId, selectModel]
  );
  const placeholder = t("composerPlaceholder");
  // The composer has no option for its placeholder, and React leaves the
  // attribute alone while its own value does not change.
  const namePlaceholder = useMemo(
    () =>
      (node: HTMLDivElement | null): void => {
        node
          ?.querySelector("textarea")
          ?.setAttribute("placeholder", placeholder);
      },
    [placeholder]
  );

  return (
    <div data-testid="project-composer" ref={namePlaceholder}>
      {/* While the chat opens, typing here would be lost. */}
      <div className={isOpening ? "opacity-60" : undefined} inert={isOpening}>
        <ProjectComposerScope
          attachments={attachments}
          chatId={chatId}
          onLeave={(href) => router.push(href)}
          projectId={project.id}
          uploadPendingText={tChat("modelSwitchUploadPending")}
          uploadsPendingRef={uploadsPendingRef}
        >
          <MultimodalInput
            attachments={attachments}
            chatId={chatId}
            input={input}
            isVoiceInputEnabled={isVoiceInputEnabled}
            onSelectModel={onSelectModel}
            sendMessage={send}
            setAttachments={setAttachments}
            setInput={setInput}
            status="ready"
            stop={ignoreStop}
            uploadsPendingRef={uploadsPendingRef}
          />
        </ProjectComposerScope>
      </div>
      <output aria-live="polite" className="block text-center text-ink-3">
        {isOpening ? (
          <span className="mt-1 block text-[13px]">{t("opening")}</span>
        ) : null}
      </output>
    </div>
  );
}
