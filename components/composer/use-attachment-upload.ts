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
  type UploadResult,
  uploadFiles,
} from "@/client/shared/api/upload-file";
import {
  isUnconvertedImage,
  toSendableImage,
} from "@/client/shared/images/to-sendable-image";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";

import { toAttachment } from "./to-attachment";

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
    (file: File, result: UploadResult, sentFile: File) => {
      const settled = toAttachment({ pickedFile: file, sentFile, result });
      if (settled) {
        const { attachment, truncatedName } = settled;
        if (truncatedName !== null) {
          toast.warning(tInput("uploadTruncated", { name: truncatedName }));
        }
        setAttachments((current) => [...current, attachment]);
        return;
      }
      if (result.status === "failed") {
        const message = getUploadErrorMessage(result.error, {
          purpose: "chat_attachment",
          fileName: file.name,
          isUnconvertedImage: isUnconvertedImage(sentFile),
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
        prepareFile: toSendableImage,
        onSettled: (file, result, sentFile) => {
          handleSettled(file, result, sentFile);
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
