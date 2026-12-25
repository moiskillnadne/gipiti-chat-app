import { toSafeExtension } from "@/lib/attachments/safe-file-extension";
import type { UploadPurpose } from "@/server/db/schema";

const MAX_MEDIA_TYPE_LENGTH = 100;
const MEDIA_TYPE_PATTERN = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;

export type RefusedFileDescription = {
  purpose: UploadPurpose;
  declaredMediaType: string;
  extension: string;
  sizeBytes: number;
};

/** `none` when absent, the bare `type/subtype` when well formed, else `invalid`. */
const toSafeMediaType = (declaredMediaType: string | undefined): string => {
  const [essence = ""] = (declaredMediaType ?? "").split(";");
  const mediaType = essence.trim().toLowerCase();
  if (!declaredMediaType?.trim()) {
    return "none";
  }

  return mediaType.length <= MAX_MEDIA_TYPE_LENGTH &&
    MEDIA_TYPE_PATTERN.test(mediaType)
    ? mediaType
    : "invalid";
};

/** What may be logged about a refused file: never its name or its owner. */
export const describeRefusedFile = ({
  purpose,
  filename,
  declaredMediaType,
  sizeBytes,
}: {
  purpose: UploadPurpose;
  filename: string;
  declaredMediaType: string | undefined;
  sizeBytes: number;
}): RefusedFileDescription => ({
  purpose,
  declaredMediaType: toSafeMediaType(declaredMediaType),
  extension: toSafeExtension(filename),
  sizeBytes,
});
