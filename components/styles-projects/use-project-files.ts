"use client";

import { useCallback, useState } from "react";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { ProjectFileDto } from "@/client/shared/api/types";
import { getUploadErrorMessage } from "@/client/shared/api/upload-error-message";
import {
  mapWithConcurrency,
  UPLOAD_CONCURRENCY,
  uploadFile,
} from "@/client/shared/api/upload-file";
import { useTranslations } from "@/lib/i18n/translate";

import { toast } from "../toast";

type UseProjectFilesResult = {
  files: ProjectFileDto[];
  isUploading: boolean;
  uploadFiles: (selected: FileList | File[]) => Promise<void>;
  deleteFile: (fileId: string) => Promise<void>;
};

/**
 * The files of one project. A file is uploaded straight to the store
 * (`purpose: "project_file"`, three at a time) and then made a file of the
 * project with `POST /projects/{projectId}/files`.
 */
export const useProjectFiles = (
  projectId: string,
  initialFiles: ProjectFileDto[]
): UseProjectFilesResult => {
  const tShared = useTranslations("editorShared");
  const tErrors = useTranslations("errors");
  const [files, setFiles] = useState<ProjectFileDto[]>(initialFiles);
  const [isUploading, setIsUploading] = useState(false);

  const showFileError = useCallback(
    (error: unknown, fileName: string, stage: "upload" | "attach") => {
      const message = getUploadErrorMessage(error, {
        purpose: "project_file",
        fileName,
        stage,
      });
      if (message) {
        toast({
          type: "error",
          description: tErrors(message.key, message.values),
        });
      }
    },
    [tErrors]
  );

  const uploadAndAttach = useCallback(
    async (file: File): Promise<void> => {
      const upload = await uploadFile(file, { purpose: "project_file" });
      if (upload.status === "aborted") {
        return;
      }
      if (upload.status === "failed") {
        showFileError(upload.error, file.name, "upload");
        return;
      }
      try {
        const attached = await api.projects.files.attach({
          projectId,
          uploadId: upload.file.uploadId,
        });
        setFiles((current) => [attached, ...current]);
      } catch (error) {
        showFileError(error, file.name, "attach");
      }
    },
    [projectId, showFileError]
  );

  const uploadFiles = useCallback(
    async (selected: FileList | File[]): Promise<void> => {
      setIsUploading(true);
      try {
        await mapWithConcurrency(
          Array.from(selected),
          UPLOAD_CONCURRENCY,
          uploadAndAttach
        );
      } finally {
        setIsUploading(false);
      }
    },
    [uploadAndAttach]
  );

  const deleteFile = useCallback(
    async (fileId: string): Promise<void> => {
      try {
        await api.projects.files.remove({ projectId, fileId });
      } catch (error) {
        // Already gone (another tab, a retry): the list only needs the row removed.
        if (getApiErrorCode(error) !== "NOT_FOUND") {
          toast({ type: "error", description: tShared("files.deleteError") });
          return;
        }
      }
      setFiles((current) => current.filter((file) => file.id !== fileId));
    },
    [projectId, tShared]
  );

  return { files, isUploading, uploadFiles, deleteFile };
};
