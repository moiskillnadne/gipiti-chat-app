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
import { useIsMobile } from "@/hooks/use-mobile";
import type { PhotoLimitNotice } from "@/lib/chat/photo-limit-notice";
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
/**
 * A phone's last row leaves at once: taken out of the flow, it would be drawn
 * under the field as that shrinks.
 */
const GONE = { opacity: 0, transition: { duration: 0 } } as const;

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
  /** The model will not take every photo: said under the tiles. */
  photoLimitNotice: PhotoLimitNotice | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  /** See `ComposerFrame`: what moves when the field grows. */
  motion: ComposerMotion;
  /** A tile or the row left after its exit animation. */
  onControlGone: () => void;
};

/** Attached files and the uploads in progress, above the textarea. */
export function ComposerAttachmentRow({
  attachments,
  uploadQueue,
  setAttachments,
  photoLimitNotice,
  fileInputRef,
  motion: composerMotion,
  onControlGone,
}: ComposerAttachmentRowProps) {
  const tInput = useTranslations("chat.input");
  const tMedia = useTranslations("chat.media");
  const lightbox = useMediaLightbox();
  const isPhone = useIsMobile();
  const hasFiles = attachments.length > 0 || uploadQueue.length > 0;
  const noticeText = photoLimitNotice
    ? tInput(
        `photoLimit.${photoLimitNotice.key}`,
        "values" in photoLimitNotice ? photoLimitNotice.values : undefined
      )
    : "";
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
    <>
      {/* On a phone `popLayout` takes the leaving row out of the flow at once,
      so the field does not wait for it. It needs the child's ref, hence the
      inner element. */}
      <AnimatePresence
        initial={false}
        mode={isPhone ? "popLayout" : "sync"}
        onExitComplete={onControlGone}
      >
        {hasFiles ? (
          <motion.div
            {...composerMotion}
            animate={SHOWN}
            className="max-md:min-w-0 max-md:[grid-area:files]"
            exit={isPhone ? GONE : LEAVING}
            initial={HIDDEN}
          >
            <div
              className="relative flex gap-2 overflow-x-auto rounded-t-[25px] px-2 pt-2 [scrollbar-width:none] md:flex-wrap md:overflow-x-visible md:rounded-t-[19px]"
              data-testid="attachments-preview"
              ref={rowRef}
            >
              <AnimatePresence
                initial={false}
                mode="popLayout"
                onExitComplete={onControlGone}
              >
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
            </div>
            {noticeText ? (
              // Read out by the live region below, which is there before the text.
              <p
                aria-hidden="true"
                className="px-4 pt-1.5 text-[13px] text-ink-3 leading-[1.45]"
                data-testid="photo-limit-notice"
              >
                {noticeText}
              </p>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
      <output aria-live="polite" className="sr-only">
        {noticeText}
      </output>
    </>
  );
}
