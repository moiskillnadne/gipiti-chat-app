"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  type Dispatch,
  forwardRef,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from "react";

import { useMediaLightbox } from "@/components/elements/media-lightbox-provider";
import { useTranslations } from "@/lib/i18n/translate";
import type { Attachment } from "@/lib/types";
import { AttachmentItem, UploadingItem } from "./attachment-item";
import type { ComposerMotion } from "./composer-motion";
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

type TileProps = {
  /** Which tiles there are: they are measured only when this changes. */
  layoutDependency: string;
  children: ReactNode;
};

/**
 * One tile; its neighbours slide into the room it leaves. The ref is for
 * `popLayout`, which takes the leaving tile out of the flow.
 */
const Tile = forwardRef<HTMLDivElement, TileProps>(function ForwardedTile(
  { layoutDependency, children },
  ref
) {
  return (
    <motion.div
      animate={SHOWN}
      className="flex-none"
      exit={LEAVING}
      initial={HIDDEN}
      layout="position"
      layoutDependency={layoutDependency}
      ref={ref}
    >
      {children}
    </motion.div>
  );
});

type ComposerAttachmentRowProps = {
  attachments: Attachment[];
  uploadQueue: ReturnType<typeof useComposerFiles>["uploadQueue"];
  setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  /** See `ComposerFrame`: what moves when the field grows. */
  motion: ComposerMotion;
};

/** Attached files and the uploads in progress, above the textarea. */
export function ComposerAttachmentRow({
  attachments,
  uploadQueue,
  setAttachments,
  fileInputRef,
  motion: composerMotion,
}: ComposerAttachmentRowProps) {
  const tInput = useTranslations("chat.input");
  const tMedia = useTranslations("chat.media");
  const lightbox = useMediaLightbox();
  const hasFiles = attachments.length > 0 || uploadQueue.length > 0;
  const tileKeys = [
    ...attachments.map((attachment) => attachment.url),
    ...uploadQueue.map((entry) => entry.id),
  ].join(" ");
  const rowRef = useRef<HTMLDivElement>(null);
  const uploadCount = uploadQueue.length;
  const previousUploadCountRef = useRef(uploadCount);

  // A phone's row scrolls sideways: bring the files just picked into view.
  useEffect(() => {
    const row = rowRef.current;
    if (row && uploadCount > previousUploadCountRef.current) {
      row.scrollLeft = row.scrollWidth;
    }
    previousUploadCountRef.current = uploadCount;
  }, [uploadCount]);

  return (
    <AnimatePresence initial={false}>
      {hasFiles ? (
        <motion.div
          {...composerMotion}
          animate={SHOWN}
          className="relative flex gap-2 overflow-x-auto rounded-t-[25px] px-2 pt-2 [scrollbar-width:none] max-md:min-w-0 md:flex-wrap md:overflow-x-visible md:rounded-t-[19px] max-md:[grid-area:files]"
          data-testid="attachments-preview"
          exit={LEAVING}
          initial={HIDDEN}
          ref={rowRef}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {attachments.map((attachment) => (
              <Tile key={attachment.url} layoutDependency={tileKeys}>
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
              <Tile key={entry.id} layoutDependency={tileKeys}>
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
