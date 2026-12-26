"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";

import type {
  MemoryDto,
  ProjectDto,
  ProjectFileDto,
} from "@/client/shared/api/types";
import { useProjectMemoryCount } from "@/components/memory/hooks/use-project-memory-count";

import { useProjectActions } from "../hooks/use-project-actions";
import { DropOverlay } from "./drop-overlay";
import { useDraftChatId } from "./hooks/use-draft-chat-id";
import { useHomeDialogs } from "./hooks/use-home-dialogs";
import { useLiveProject } from "./hooks/use-live-project";
import { usePageDrop } from "./hooks/use-page-drop";
import { useProjectChats } from "./hooks/use-project-chats";
import { useProjectFileList } from "./hooks/use-project-file-list";
import { useProjectUploads } from "./hooks/use-project-uploads";
import { PROJECT_FILE_ACCEPT } from "./model/file-text";
import { ProjectAside } from "./project-aside";
import { ProjectChats } from "./project-chats";
import { ProjectComposer } from "./project-composer";
import { ProjectDialogs } from "./project-dialogs";
import { ProjectHeader } from "./project-header";
import {
  ArchivedNotice,
  EarlierChatsNotice,
  MediaModelNotice,
} from "./project-notices";
import { ProjectTiles } from "./project-tiles";
import { ProjectTitle } from "./project-title";

type ProjectHomeProps = {
  initialProject: ProjectDto;
  initialFiles: ProjectFileDto[];
  /** Null while memory is off for the user. */
  initialMemory: MemoryDto | null;
  isVoiceInputEnabled: boolean;
};

/** The project page: its chats, instructions and files. */
export function ProjectHome({
  initialProject,
  initialFiles,
  initialMemory,
  isVoiceInputEnabled,
}: ProjectHomeProps) {
  const router = useRouter();
  const project = useLiveProject(initialProject);
  const chats = useProjectChats(project.id);
  const memoryCount = useProjectMemoryCount(project.id, initialMemory);
  const fileList = useProjectFileList(project.id, initialFiles);
  const uploads = useProjectUploads(project.id, fileList.add);
  const drop = usePageDrop((files) => {
    uploads.upload(files);
  });
  const actions = useProjectActions();
  const chatId = useDraftChatId(project.id);
  const { dialog, returnFocusRef, openDialog, closeDialog } = useHomeDialogs();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pickFiles = (): void => fileInputRef.current?.click();
  const addChats = (returnFocusTo: HTMLElement | null): void =>
    openDialog("chats", returnFocusTo);
  const openInstructions = (button: HTMLElement): void =>
    openDialog("instructions", button);
  const openFiles = (button: HTMLElement): void => openDialog("files", button);

  const deleteProject = async (deleted: ProjectDto): Promise<void> => {
    if (await actions.remove(deleted)) {
      router.push("/projects");
    }
  };

  // Size containment: a long name must truncate, not widen the page.
  return (
    <div
      className="relative flex h-dvh min-w-0 flex-col [contain:inline-size]"
      {...drop.handlers}
    >
      <ProjectHeader
        handlers={{
          onTogglePin: () => actions.togglePin(project),
          onRename: (returnFocusTo) => openDialog("edit", returnFocusTo),
          onAddChats: addChats,
          onArchive: () => actions.archive(project),
          onRestore: () => actions.restore(project),
          onDelete: (returnFocusTo) => openDialog("delete", returnFocusTo),
        }}
        project={project}
      />
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid min-h-full w-full max-w-[1180px] @min-[51rem]:grid-cols-[minmax(0,1fr)_clamp(20rem,32cqw,26rem)] @min-[51rem]:gap-10 px-4 md:px-8 md:pt-6">
          <div className="flex min-w-0 flex-col gap-4 md:gap-5 md:pb-12">
            <ProjectTitle project={project} />
            <ProjectTiles
              fileCount={fileList.files.length}
              memoryCount={memoryCount}
              onOpenFiles={openFiles}
              onOpenInstructions={openInstructions}
              project={project}
            />
            {project.isArchived ? (
              <ArchivedNotice onRestore={() => actions.restore(project)} />
            ) : (
              // One composer: docked at the bottom on a phone, in place above.
              <div className="max-md:-mx-2 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:order-last max-md:mt-auto max-md:bg-paper max-md:pt-2 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <MediaModelNotice />
                {chatId ? (
                  <ProjectComposer
                    chatId={chatId}
                    isVoiceInputEnabled={isVoiceInputEnabled}
                    project={project}
                  />
                ) : (
                  <div className="h-[104px]" />
                )}
              </div>
            )}
            <EarlierChatsNotice
              chatCount={chats.chats?.length}
              isArchived={project.isArchived}
              onAddChats={addChats}
              projectId={project.id}
              usageCount={project.usageCount}
            />
            <ProjectChats
              hasMemory={memoryCount !== null}
              isArchived={project.isArchived}
              list={chats}
              onAddChats={addChats}
              projectId={project.id}
            />
          </div>
          <ProjectAside
            fileList={fileList}
            memoryCount={memoryCount}
            onOpenFiles={openFiles}
            onOpenInstructions={openInstructions}
            onPick={pickFiles}
            pending={uploads.pending}
            project={project}
          />
        </div>
      </div>
      <input
        accept={PROJECT_FILE_ACCEPT}
        className="hidden"
        data-testid="project-file-input"
        multiple
        onChange={(event) => {
          if (event.target.files) {
            uploads.upload(Array.from(event.target.files));
            event.target.value = "";
          }
        }}
        ref={fileInputRef}
        tabIndex={-1}
        type="file"
      />
      <output aria-live="polite" className="sr-only">
        {uploads.announcement}
      </output>
      <ProjectDialogs
        actions={actions}
        dialog={dialog}
        fileList={fileList}
        onChatsAdded={chats.reset}
        onClose={closeDialog}
        onDeleteProject={deleteProject}
        onPick={pickFiles}
        pending={uploads.pending}
        project={project}
        returnFocusRef={returnFocusRef}
      />
      {drop.isDragging ? <DropOverlay /> : null}
    </div>
  );
}
