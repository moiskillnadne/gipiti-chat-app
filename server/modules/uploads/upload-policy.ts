import { resolveTextAttachmentMediaType } from "@/lib/ai/text-attachments";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import type { UploadPurpose } from "@/server/db/schema";

const MEDIA_TYPE_JPEG = "image/jpeg";
const MEDIA_TYPE_PNG = "image/png";
const MEDIA_TYPE_PDF = "application/pdf";
const MEDIA_TYPE_DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MEDIA_TYPE_DOC = "application/msword";

const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024;

/** The binary types a client may declare, per purpose (as the legacy routes). */
const BINARY_MEDIA_TYPES: Record<UploadPurpose, readonly string[]> = {
  chat_attachment: [
    MEDIA_TYPE_JPEG,
    MEDIA_TYPE_PNG,
    MEDIA_TYPE_PDF,
    MEDIA_TYPE_DOCX,
  ],
  project_file: [MEDIA_TYPE_PDF, MEDIA_TYPE_DOCX, MEDIA_TYPE_DOC],
};

export const MAX_UPLOAD_BYTES: Record<UploadPurpose, number> = {
  chat_attachment: MAX_ATTACHMENT_BYTES,
  project_file: MAX_PROJECT_FILE_BYTES,
};

/** Used only when the client declares no media type at all. */
const BINARY_MEDIA_TYPE_BY_EXTENSION: Record<string, string> = {
  ".jpg": MEDIA_TYPE_JPEG,
  ".jpeg": MEDIA_TYPE_JPEG,
  ".png": MEDIA_TYPE_PNG,
  ".pdf": MEDIA_TYPE_PDF,
  ".docx": MEDIA_TYPE_DOCX,
  ".doc": MEDIA_TYPE_DOC,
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
 * Unlike the legacy routes, a client that declares no type at all (a native
 * app that has only a file name) gets the binary type of a known extension.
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

  return declared === "" && inferred && allowedBinaryTypes.includes(inferred)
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
