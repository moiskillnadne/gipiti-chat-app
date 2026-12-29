"use client";

import { FileText, Loader2, X } from "lucide-react";
import Image from "next/image";

import { NameTooltip } from "@/components/ui/name-tooltip";
import { useBlobReadUrl } from "@/contexts/blob-read-context";
import { formatFileSize } from "@/lib/attachments/attachment-display";
import type { Attachment } from "@/lib/types";

const PHOTO_CLASS =
  "block size-[76px] overflow-hidden rounded-[14px] bg-paper-2";
const CARD_CLASS =
  "flex h-[76px] w-[150px] flex-col justify-between rounded-[14px] bg-paper-2 px-3 py-2.5 text-ink-2";

/** × in the corner: 24 px to see, 44 px to hit. */
function RemoveButton({
  label,
  onRemove,
}: {
  label: string | undefined;
  onRemove: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="group/remove absolute top-0 right-0 flex size-11 items-start justify-end p-[5px] [-webkit-tap-highlight-color:transparent]"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onRemove();
      }}
      // The focus stays where it was: × goes away with its file.
      onMouseDown={(event) => event.preventDefault()}
      type="button"
    >
      <span className="flex size-6 items-center justify-center rounded-full bg-ink text-paper transition-colors group-hover/remove:bg-ink-2">
        <X aria-hidden="true" className="size-3" strokeWidth={2.4} />
      </span>
    </button>
  );
}

function CardText({ name, detail }: { name?: string; detail?: string }) {
  return (
    <span className="flex min-w-0 flex-col gap-px">
      <NameTooltip name={name}>
        <span className="truncate font-medium text-[13px] text-ink leading-[1.3]">
          {name}
        </span>
      </NameTooltip>
      {detail ? (
        <span className="truncate text-[12px] text-ink-3 leading-[1.3]">
          {detail}
        </span>
      ) : null}
    </span>
  );
}

type AttachmentItemProps = {
  attachment: Attachment;
  removeLabel?: string;
  onRemove?: () => void;
  openLabel?: string;
  /** Opens the image in the fullscreen lightbox (image attachments only). */
  onOpen?: () => void;
};

/** A 76 px tile: the picture itself, or a document's name and size. */
export function AttachmentItem({
  attachment,
  removeLabel,
  onRemove,
  openLabel,
  onOpen,
}: AttachmentItemProps) {
  const toReadUrl = useBlobReadUrl();
  const { name, url, contentType, size } = attachment;
  const isImage = Boolean(contentType?.startsWith("image")) && Boolean(url);
  const picture = isImage ? (
    <Image
      alt=""
      className="size-full object-cover"
      height={76}
      src={toReadUrl(url)}
      unoptimized
      width={76}
    />
  ) : null;

  return (
    <div className="relative flex-none">
      {isImage && onOpen ? (
        <button
          aria-label={openLabel}
          className={`${PHOTO_CLASS} cursor-zoom-in`}
          onClick={onOpen}
          type="button"
        >
          {picture}
        </button>
      ) : null}
      {isImage && !onOpen ? (
        <span className={`${PHOTO_CLASS} relative`}>
          {picture}
          <span className="sr-only">{name}</span>
        </span>
      ) : null}
      {isImage ? null : (
        <div className={CARD_CLASS}>
          <FileText
            aria-hidden="true"
            className="size-[18px]"
            strokeWidth={1.6}
          />
          <CardText
            detail={size === undefined ? undefined : formatFileSize(size)}
            name={name}
          />
        </div>
      )}
      {onRemove ? (
        <RemoveButton label={removeLabel} onRemove={onRemove} />
      ) : null}
    </div>
  );
}

type UploadingItemProps = {
  filename: string;
  uploadingLabel: string;
};

/** A tile for a file whose upload has not finished yet. */
export function UploadingItem({
  filename,
  uploadingLabel,
}: UploadingItemProps) {
  return (
    <div
      aria-busy="true"
      className={`${CARD_CLASS} flex-none`}
      data-testid="attachment-uploading"
    >
      <Loader2
        aria-hidden="true"
        className="size-[18px] animate-spin text-citrus-deep"
        strokeWidth={2}
      />
      <CardText detail={uploadingLabel} name={filename} />
    </div>
  );
}
