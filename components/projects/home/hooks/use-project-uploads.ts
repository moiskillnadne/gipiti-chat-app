import { useCallback, useState } from "react";
import { useSWRConfig } from "swr";

import { track } from "@/client/shared/analytics/analytics";
import { api } from "@/client/shared/api/orpc-client";
import { PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
import type { ProjectFileDto } from "@/client/shared/api/types";
import { getUploadErrorMessage } from "@/client/shared/api/upload-error-message";
import {
  mapWithConcurrency,
  UPLOAD_CONCURRENCY,
  uploadFile,
} from "@/client/shared/api/upload-file";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";

import { getProjectFileKind } from "../model/file-text";

export type PendingUpload = { id: string; name: string };

export type ProjectUploads = {
  pending: PendingUpload[];
  /** For a live region: what is happening with the files. */
  announcement: string;
  upload: (files: File[]) => Promise<void>;
};

/** Uploads files and makes them files of the project, three at a time. */
export const useProjectUploads = (
  projectId: string,
  onAdded: (file: ProjectFileDto) => void
): ProjectUploads => {
  const t = useTranslations("projects.home");
  const tErrors = useTranslations("errors");
  const { mutate } = useSWRConfig();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [announcement, setAnnouncement] = useState("");

  const uploadOne = useCallback(
    async (file: File): Promise<void> => {
      const report = (error: unknown, stage: "upload" | "attach"): void => {
        const message = getUploadErrorMessage(error, {
          purpose: "project_file",
          fileName: file.name,
          stage,
        });
        if (message) {
          const text = tErrors(message.key, message.values);
          setAnnouncement(text);
          toast({ type: "error", description: text });
        }
      };

      const result = await uploadFile(file, { purpose: "project_file" });
      if (result.status !== "ready") {
        if (result.status === "failed") {
          report(result.error, "upload");
        }
        return;
      }
      try {
        const attached = await api.projects.files.attach({
          projectId,
          uploadId: result.file.uploadId,
        });
        onAdded(attached);
        track("project_file_added", {
          kind: getProjectFileKind(attached.name, attached.mediaType),
        });
        setAnnouncement(t("fileAdded", { name: attached.name }));
      } catch (error) {
        report(error, "attach");
      }
    },
    [projectId, onAdded, t, tErrors]
  );

  const upload = useCallback(
    async (files: File[]): Promise<void> => {
      const entries = files.map((file) => ({
        file,
        id: crypto.randomUUID(),
      }));
      setPending((current) => [
        ...current,
        ...entries.map(({ file, id }) => ({ id, name: file.name })),
      ]);
      setAnnouncement(t("filesUploading", { count: files.length }));
      await mapWithConcurrency(
        entries,
        UPLOAD_CONCURRENCY,
        async ({ file, id }) => {
          try {
            await uploadOne(file);
          } finally {
            setPending((current) => current.filter((entry) => entry.id !== id));
          }
        }
      );
      mutate(PROJECTS_SWR_KEY);
    },
    [uploadOne, mutate, t]
  );

  return { pending, announcement, upload };
};
