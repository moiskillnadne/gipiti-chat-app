"use client";

import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useState,
} from "react";
import { toast } from "sonner";

import { getUploadErrorMessage } from "@/client/shared/api/upload-error-message";
import {
  type ReadyUpload,
  type UploadResult,
  uploadFiles,
} from "@/client/shared/api/upload-file";
import { MAX_ATTACHMENT_NAME_LENGTH } from "@/lib/attachments/attachment-limits";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";

/** A file still uploading; `id` keeps same-named files apart. */
export type UploadQueueEntry = {
  id: string;
  name: string;
  size: number;
};

type UseAttachmentUploadResult = {
  uploadQueue: UploadQueueEntry[];
  uploadAttachments: (files: File[]) => Promise<void>;
};

/**
 * The attachment of a chat turn. The name is the user's own (the stored
 * pathname differs) and the size is the original one, both shown on the card;
 * `contentType` is what the store holds the file as.
 */
const toAttachment = (file: File, ready: ReadyUpload): Attachment => ({
  url: ready.url,
  name: file.name.slice(0, MAX_ATTACHMENT_NAME_LENGTH),
  contentType: ready.mediaType,
  size: file.size,
});

/**
 * Uploads the files picked for a chat turn straight to the store (three at a
 * time). Each file leaves the queue, and joins the attachments, as soon as its
 * own upload settles instead of waiting for the whole batch.
 */
export const useAttachmentUpload = (
  setAttachments: Dispatch<SetStateAction<Attachment[]>>
): UseAttachmentUploadResult => {
  const tInput = useTranslations("chat.input");
  const tErrors = useTranslations("errors");
  const [uploadQueue, setUploadQueue] = useState<UploadQueueEntry[]>([]);

  const handleSettled = useCallback(
    (file: File, result: UploadResult) => {
      if (result.status === "ready") {
        if (result.file.isTruncated) {
          toast.warning(tInput("uploadTruncated", { name: file.name }));
        }
        setAttachments((current) => [
          ...current,
          toAttachment(file, result.file),
        ]);
        return;
      }
      if (result.status === "failed") {
        const message = getUploadErrorMessage(result.error, {
          purpose: "chat_attachment",
          fileName: file.name,
        });
        if (message) {
          toast.error(tErrors(message.key, message.values));
        }
      }
    },
    [setAttachments, tErrors, tInput]
  );

  const uploadAttachments = useCallback(
    async (files: File[]): Promise<void> => {
      if (files.length === 0) {
        return;
      }
      const queueIdByFile = new Map(
        files.map((file) => [file, crypto.randomUUID()])
      );
      setUploadQueue((current) => [
        ...current,
        ...files.map((file) => ({
          id: queueIdByFile.get(file) ?? "",
          name: file.name,
          size: file.size,
        })),
      ]);

      await uploadFiles(files, {
        purpose: "chat_attachment",
        onSettled: (file, result) => {
          handleSettled(file, result);
          setUploadQueue((current) =>
            current.filter((entry) => entry.id !== queueIdByFile.get(file))
          );
        },
      });
    },
    [handleSettled]
  );

  return { uploadQueue, uploadAttachments };
};
