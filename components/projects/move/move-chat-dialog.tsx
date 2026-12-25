"use client";

import { X } from "lucide-react";
import { type RefObject, useMemo } from "react";
import { ProjectList } from "@/components/composer/project-list";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useChatMoves } from "@/contexts/chat-moves-context";
import { ProjectContext, useProject } from "@/contexts/project-context";
import { useTranslations } from "@/lib/i18n/translate";
import { useUnlistedProject } from "../chat/use-unlisted-project";
import { useIsNarrow } from "../hooks/use-is-narrow";

type MoveChatDialogProps = {
  chatId: string;
  projectId: string | null;
  onClose: () => void;
  /** The history row's menu button: focus goes back to it. */
  returnFocusRef: RefObject<HTMLElement | null>;
};

/** Moving a chat of the history: the composer's project list for that chat. */
export function MoveChatDialog({
  chatId,
  projectId,
  onClose,
  returnFocusRef,
}: MoveChatDialogProps) {
  const tSidebar = useTranslations("chat.sidebar");
  const tMenu = useTranslations("chat.input.addMenu");
  const isPhone = useIsNarrow();
  const parent = useProject();
  const { moveChat } = useChatMoves();
  const { project: unlisted } = useUnlistedProject(
    projectId,
    parent.projects,
    parent.isLoading
  );
  const title = tSidebar("moveDialogTitle");

  const value = useMemo(
    () => ({
      ...parent,
      currentProjectId: projectId,
      setProjectId: (nextProjectId: string | null): void => {
        if (nextProjectId !== projectId) {
          moveChat({
            chatId,
            fromProjectId: projectId,
            toProjectId: nextProjectId,
          });
        }
      },
      projects: unlisted ? [...parent.projects, unlisted] : parent.projects,
    }),
    [parent, projectId, unlisted, moveChat, chatId]
  );

  const handleOpenChange = (isOpen: boolean): void => {
    if (!isOpen) {
      onClose();
    }
  };

  // The shell is picked once the width is known: a dialog must not swap it.
  if (isPhone === undefined) {
    return null;
  }

  return (
    <ProjectContext.Provider value={value}>
      {isPhone ? (
        <BottomSheet
          isOpen
          onOpenChange={handleOpenChange}
          title={title}
          triggerRef={returnFocusRef}
        >
          <SheetHeader
            buttonLabel={tMenu("close")}
            isDeeper={false}
            onButtonClick={onClose}
            title={title}
          />
          <div className="max-h-(--sheet-max-height) min-h-0 overflow-y-auto px-3.5 pb-(--sheet-bottom-space)">
            <ProjectList isPhone onDone={onClose} />
          </div>
        </BottomSheet>
      ) : (
        <Dialog onOpenChange={handleOpenChange} open>
          <DialogContent
            aria-describedby={undefined}
            className="w-[min(380px,calc(100vw-2rem))] gap-2 rounded-[20px] bg-paper p-3"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              returnFocusRef.current?.focus();
            }}
          >
            <div className="flex items-center justify-between gap-3 pl-2">
              <DialogTitle className="font-medium text-base text-ink">
                {title}
              </DialogTitle>
              <button
                aria-label={tMenu("close")}
                className="flex size-10 items-center justify-center rounded-[12px] text-ink hover:bg-paper-2 [@media(pointer:coarse)]:size-11"
                onClick={onClose}
                type="button"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <ProjectList isPhone={false} onDone={onClose} />
          </DialogContent>
        </Dialog>
      )}
    </ProjectContext.Provider>
  );
}
