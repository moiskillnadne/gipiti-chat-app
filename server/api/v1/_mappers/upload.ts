import type {
  CompleteUploadDto,
  StartUploadDto,
} from "@/server/api/v1/_schemas/upload";
import type { ClientUploadRequest } from "@/server/integrations/blob/client-upload";
import type { ReadyUpload } from "@/server/modules/uploads/complete-upload";

export const toStartUploadDto = ({
  uploadId,
  mediaType,
  maxSizeBytes,
  expiresAt,
  request,
}: {
  uploadId: string;
  mediaType: string;
  maxSizeBytes: number;
  expiresAt: Date;
  request: ClientUploadRequest;
}): StartUploadDto => ({
  id: uploadId,
  status: "pending",
  mediaType,
  maxSizeBytes,
  expiresAt: expiresAt.toISOString(),
  upload: request,
});

export const toCompleteUploadDto = (
  upload: ReadyUpload
): CompleteUploadDto => ({
  id: upload.id,
  status: "ready",
  url: upload.url,
  name: upload.name,
  mediaType: upload.mediaType,
  sizeBytes: upload.sizeBytes,
  isTruncated: upload.isTruncated,
});
