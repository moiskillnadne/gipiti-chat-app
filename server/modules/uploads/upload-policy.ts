import { resolveTextAttachmentMediaType } from "@/lib/ai/text-attachments";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import {
  POTX_MIME_TYPE,
  PPTX_MIME_TYPE,
} from "@/lib/attachments/presentation-types";
import type { UploadPurpose } from "@/server/db/schema";

const MEDIA_TYPE_JPEG = "image/jpeg";
const MEDIA_TYPE_PNG = "image/png";
const MEDIA_TYPE_PDF = "application/pdf";
const MEDIA_TYPE_DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024;

/** The binary types a client may declare, per purpose (as the legacy routes). */
const BINARY_MEDIA_TYPES: Record<UploadPurpose, readonly string[]> = {
  chat_attachment: [
    MEDIA_TYPE_JPEG,
    MEDIA_TYPE_PNG,
    MEDIA_TYPE_PDF,
    MEDIA_TYPE_DOCX,
    PPTX_MIME_TYPE,
    POTX_MIME_TYPE,
  ],
  project_file: [MEDIA_TYPE_PDF, MEDIA_TYPE_DOCX],
};

export const MAX_UPLOAD_BYTES: Record<UploadPurpose, number> = {
  chat_attachment: MAX_ATTACHMENT_BYTES,
  project_file: MAX_PROJECT_FILE_BYTES,
};

/** What a picker reports when it does not know the type. */
const MEDIA_TYPE_UNKNOWN = "application/octet-stream";

/** The extension a file of a resolved type gets when its name has none. */
const EXTENSION_BY_MEDIA_TYPE: Record<string, string> = {
  [MEDIA_TYPE_JPEG]: ".jpg",
  [MEDIA_TYPE_PNG]: ".png",
  [MEDIA_TYPE_PDF]: ".pdf",
  [MEDIA_TYPE_DOCX]: ".docx",
  [PPTX_MIME_TYPE]: ".pptx",
  [POTX_MIME_TYPE]: ".potx",
  "text/markdown": ".md",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "text/tab-separated-values": ".tsv",
};

export const extensionForMediaType = (mediaType: string): string =>
  EXTENSION_BY_MEDIA_TYPE[mediaType] ?? "";

/** Used only when the client declares no media type (or a generic one). */
const BINARY_MEDIA_TYPE_BY_EXTENSION: Record<string, string> = {
  ".jpg": MEDIA_TYPE_JPEG,
  ".jpeg": MEDIA_TYPE_JPEG,
  ".png": MEDIA_TYPE_PNG,
  ".pdf": MEDIA_TYPE_PDF,
  ".docx": MEDIA_TYPE_DOCX,
  ".pptx": PPTX_MIME_TYPE,
  ".potx": POTX_MIME_TYPE,
};

const extensionOf = (filename: string): string => {
  const dotIndex = filename.lastIndexOf(".");

  return dotIndex === -1 ? "" : filename.slice(dotIndex).toLowerCase();
};

/**
 * The media type a file is stored and served with, or undefined when the
 * purpose does not accept it. As in the legacy routes, a binary type is
 * taken from what the client declared and a text file (.md, .txt, .csv,
 * code) from its extension, because browsers report text types unreliably.
 * Unlike the legacy routes, a client that declares no type, or only
 * `application/octet-stream` (what Android pickers report for PDF and DOCX),
 * gets the binary type of a known extension.
 */
export const resolveUploadMediaType = ({
  purpose,
  filename,
  declaredMediaType,
}: {
  purpose: UploadPurpose;
  filename: string;
  declaredMediaType?: string;
}): string | undefined => {
  const allowedBinaryTypes = BINARY_MEDIA_TYPES[purpose];
  const declared = declaredMediaType?.trim().toLowerCase() ?? "";

  if (allowedBinaryTypes.includes(declared)) {
    return declared;
  }

  const textMediaType = resolveTextAttachmentMediaType(filename);
  if (textMediaType) {
    return textMediaType;
  }

  const inferred = BINARY_MEDIA_TYPE_BY_EXTENSION[extensionOf(filename)];

  const isTypeMissing = declared === "" || declared === MEDIA_TYPE_UNKNOWN;

  return isTypeMissing && inferred && allowedBinaryTypes.includes(inferred)
    ? inferred
    : undefined;
};

/** A stored file is read as UTF-8 text and re-encoded, so it is not binary. */
export const isTextMediaType = (
  purpose: UploadPurpose,
  mediaType: string
): boolean => !BINARY_MEDIA_TYPES[purpose].includes(mediaType);

/** Only a chat attachment is normalised to UTF-8; a project file is stored as sent. */
export const shouldNormaliseText = (
  purpose: UploadPurpose,
  mediaType: string
): boolean =>
  purpose === "chat_attachment" && isTextMediaType(purpose, mediaType);
