"use client";

import type { Dispatch, RefObject, SetStateAction } from "react";

import { useMediaLightbox } from "@/components/elements/media-lightbox-provider";
import { formatFileSize } from "@/lib/attachments/attachment-display";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";
import { AttachmentItem, UploadingItem } from "./attachment-item";
import type { useComposerFiles } from "./use-composer-files";

type ComposerAttachmentRowProps = {
  attachments: Attachment[];
  uploadQueue: ReturnType<typeof useComposerFiles>["uploadQueue"];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
};

/** Attached files and the uploads in progress, above the textarea. */
export function ComposerAttachmentRow({
  attachments,
  uploadQueue,
  setAttachments,
  fileInputRef,
}: ComposerAttachmentRowProps) {
  const tInput = useTranslations("chat.input");
  const tMedia = useTranslations("chat.media");
  const lightbox = useMediaLightbox();

  if (attachments.length === 0 && uploadQueue.length === 0) {
    return null;
  }

  return (
    <div
      className="flex flex-wrap gap-2 px-3 pt-3"
      data-testid="attachments-preview"
    >
      {attachments.map((attachment) => (
        <AttachmentItem
          attachment={attachment}
          key={attachment.url}
          onOpen={
            lightbox
              ? () =>
                  lightbox.openMedia(attachment.url, {
                    mediaType: "image",
                    prompt: attachment.name,
                  })
              : undefined
          }
          onRemove={() => {
            setAttachments((current) =>
              current.filter((a) => a.url !== attachment.url)
            );
            if (fileInputRef.current) {
              fileInputRef.current.value = "";
            }
          }}
          openLabel={tMedia("openImage")}
          removeLabel={tInput("removeAttachment")}
        />
      ))}
      {uploadQueue.map((entry) => (
        <UploadingItem
          filename={entry.name}
          key={entry.id}
          sizeLabel={formatFileSize(entry.size)}
          uploadingLabel={tInput("uploading")}
        />
      ))}
    </div>
  );
}
