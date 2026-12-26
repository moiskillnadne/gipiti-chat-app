"use client";

import type { RefObject } from "react";
import { useState } from "react";

import type { ProjectDto } from "@/client/shared/api/types";

import type { ProjectActions } from "../hooks/use-project-actions";
import { DeleteProjectDialog } from "../sheets/delete-project-dialog";
import { EditProjectDialog } from "../sheets/edit-project-dialog";
import { AddChatsDialog } from "./add-chats-dialog";
import { DeleteFileDialog } from "./delete-file-dialog";
import { FilesDialog } from "./files-dialog";
import type { HomeDialog } from "./hooks/use-home-dialogs";
import type { ProjectFileList } from "./hooks/use-project-file-list";
import type { PendingUpload } from "./hooks/use-project-uploads";
import { InstructionsDialog } from "./instructions-dialog";

type ProjectDialogsProps = {
  project: ProjectDto;
  dialog: HomeDialog | null;
  returnFocusRef: RefObject<HTMLElement | null>;
  actions: ProjectActions;
  fileList: ProjectFileList;
  pending: PendingUpload[];
  onPick: () => void;
  onChatsAdded: () => void;
  onDeleteProject: (project: ProjectDto) => void;
  onClose: () => void;
};

export function ProjectDialogs({
  project,
  dialog,
  returnFocusRef,
  actions,
  fileList,
  pending,
  onPick,
  onChatsAdded,
  onDeleteProject,
  onClose,
}: ProjectDialogsProps) {
  const [deletedFileId, setDeletedFileId] = useState<string | null>(null);
  const deletedFile = fileList.files.find((file) => file.id === deletedFileId);
  const shared = { onClose, returnFocusRef };

  return (
    <>
      {dialog === "edit" ? (
        <EditProjectDialog
          {...shared}
          onSave={actions.saveDetails}
          project={project}
        />
      ) : null}
      {dialog === "delete" ? (
        <DeleteProjectDialog
          {...shared}
          onConfirm={onDeleteProject}
          project={project}
        />
      ) : null}
      {dialog === "instructions" ? (
        <InstructionsDialog {...shared} project={project} />
      ) : null}
      {dialog === "files" ? (
        <FilesDialog
          {...shared}
          fileList={fileList}
          onDelete={(fileId) => setDeletedFileId(fileId)}
          onPick={onPick}
          pending={pending}
        />
      ) : null}
      {dialog === "chats" ? (
        <AddChatsDialog
          {...shared}
          onAdded={onChatsAdded}
          projectId={project.id}
        />
      ) : null}
      {deletedFile ? (
        <DeleteFileDialog
          name={deletedFile.name}
          onClose={() => setDeletedFileId(null)}
          onConfirm={() => fileList.remove(deletedFile.id)}
        />
      ) : null}
    </>
  );
}
