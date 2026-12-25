"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { Dispatch, ReactNode, RefObject, SetStateAction } from "react";

import { useMediaLightbox } from "@/components/elements/media-lightbox-provider";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";
import { AttachmentItem, UploadingItem } from "./attachment-item";
import type { useComposerFiles } from "./use-composer-files";

const HIDDEN = { opacity: 0, scale: 0.96 } as const;
const SHOWN = {
  opacity: 1,
  scale: 1,
  transition: { duration: 0.2 },
} as const;
const LEAVING = {
  opacity: 0,
  scale: 0.96,
  transition: { duration: 0.15 },
} as const;

/** One tile; its neighbours slide into the room it leaves. */
function Tile({ children }: { children: ReactNode }) {
  return (
    <motion.div
      animate={SHOWN}
      className="flex-none"
      exit={LEAVING}
      initial={HIDDEN}
      layout="position"
    >
      {children}
    </motion.div>
  );
}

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
  const hasFiles = attachments.length > 0 || uploadQueue.length > 0;

  return (
    <AnimatePresence initial={false}>
      {hasFiles ? (
        <motion.div
          animate={SHOWN}
          className="relative flex gap-2 overflow-x-auto rounded-t-[25px] px-2 pt-2 [scrollbar-width:none] md:rounded-t-[19px]"
          data-testid="attachments-preview"
          exit={LEAVING}
          initial={HIDDEN}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {attachments.map((attachment) => (
              <Tile key={attachment.url}>
                <AttachmentItem
                  attachment={attachment}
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
              </Tile>
            ))}
            {uploadQueue.map((entry) => (
              <Tile key={entry.id}>
                <UploadingItem
                  filename={entry.name}
                  uploadingLabel={tInput("uploading")}
                />
              </Tile>
            ))}
          </AnimatePresence>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
