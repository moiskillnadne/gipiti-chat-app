import { useCallback, useEffect, useState } from "react";
import useSWR, { useSWRConfig } from "swr";

import { getApiErrorCode } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import {
  getProjectFilesKey,
  PROJECTS_SWR_KEY,
} from "@/client/shared/api/swr-keys";
import type { ProjectFileDto } from "@/client/shared/api/types";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";

import { hasProcessingFile } from "../model/file-text";
import { startFilePoll } from "../model/poll";

const POLL_INTERVAL_MS = 3000;

export type ProjectFileList = {
  files: ProjectFileDto[];
  /** The time the statuses are read at; it moves while a file is being read. */
  now: number;
  /** When this browser added each file of this visit. */
  addedAt: ReadonlyMap<string, number>;
  add: (file: ProjectFileDto) => void;
  remove: (fileId: string) => Promise<void>;
};

/**
 * The files of a project. While one is being read the list is asked again, and
 * it stops by itself; a hidden tab is not polled. The timer is our own: SWR
 * restarts its `refreshInterval` on every render that passes a new function.
 */
export const useProjectFileList = (
  projectId: string,
  initialFiles: ProjectFileDto[]
): ProjectFileList => {
  const t = useTranslations("editorShared");
  const { mutate: mutateAll } = useSWRConfig();
  const [now, setNow] = useState(() => Date.now());
  const [addedAt, setAddedAt] = useState<ReadonlyMap<string, number>>(
    new Map()
  );
  const { data, mutate } = useSWR(
    getProjectFilesKey(projectId),
    async () => (await api.projects.files.list({ projectId })).items,
    { fallbackData: initialFiles }
  );
  const files = data ?? initialFiles;
  const isProcessing = hasProcessingFile(files, now, addedAt);

  useEffect(() => {
    if (!isProcessing) {
      return;
    }

    return startFilePoll({
      intervalMs: POLL_INTERVAL_MS,
      isVisible: () => document.visibilityState === "visible",
      onTick: () => setNow(Date.now()),
      refresh: () => {
        mutate();
      },
    });
  }, [isProcessing, mutate]);

  const add = useCallback(
    (file: ProjectFileDto): void => {
      const time = Date.now();
      setNow(time);
      setAddedAt((current) => new Map(current).set(file.id, time));
      // The cache is empty until the first read: the server's copy stands in.
      mutate(
        (current = initialFiles) => [
          file,
          ...current.filter((entry) => entry.id !== file.id),
        ],
        { revalidate: true }
      );
    },
    [mutate, initialFiles]
  );

  const remove = useCallback(
    async (fileId: string): Promise<void> => {
      try {
        await api.projects.files.remove({ projectId, fileId });
      } catch (error) {
        // Already gone (another tab, a retry) counts as done.
        if (getApiErrorCode(error) !== "NOT_FOUND") {
          toast({ type: "error", description: t("files.deleteError") });
          return;
        }
      }
      await mutate(
        (current = initialFiles) =>
          current.filter((file) => file.id !== fileId),
        { revalidate: false }
      );
      mutateAll(PROJECTS_SWR_KEY);
    },
    [projectId, initialFiles, mutate, mutateAll, t]
  );

  return { files, now, addedAt, add, remove };
};
