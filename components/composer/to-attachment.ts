import type { UploadResult } from "@/client/shared/api/upload-file";
import { MAX_ATTACHMENT_NAME_LENGTH } from "@/lib/attachments/attachment-limits";
import type { Attachment } from "@/lib/types";

export type SettledAttachment = {
  attachment: Attachment;
  /** The picked name to warn about when the text was cut, else `null`. */
  truncatedName: string | null;
};

/**
 * The attachment of a chat turn for a settled upload, `null` unless it is ready.
 * The name and the size are those of the file that was sent (a converted picture
 * has a new extension and size; the stored pathname differs), both shown on the
 * card; `contentType` is what the store holds the file as.
 */
export const toAttachment = ({
  pickedFile,
  sentFile,
  result,
}: {
  pickedFile: File;
  sentFile: File;
  result: UploadResult;
}): SettledAttachment | null => {
  if (result.status !== "ready") {
    return null;
  }

  return {
    attachment: {
      url: result.file.url,
      name: sentFile.name.slice(0, MAX_ATTACHMENT_NAME_LENGTH),
      contentType: result.file.mediaType,
      size: sentFile.size,
    },
    truncatedName: result.file.isTruncated ? pickedFile.name : null,
  };
};
