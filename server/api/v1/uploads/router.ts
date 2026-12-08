import { requireAuth } from "@/server/api/_kit/middleware";
import {
  toCompleteUploadDto,
  toStartUploadDto,
} from "@/server/api/v1/_mappers/upload";
import { v1 } from "@/server/api/v1/implementer";
import { isFromTrustedProxy } from "@/server/http/client-ip";
import { completeUpload } from "@/server/modules/uploads/complete-upload";
import { initiateUpload } from "@/server/modules/uploads/initiate-upload";

export const uploadsRouter = {
  start: v1.uploads.start
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await initiateUpload({
        userId: context.principal.userId,
        purpose: input.purpose,
        filename: input.filename,
        sizeBytes: input.sizeBytes,
        mediaType: input.mediaType,
        isBehindUploadFront: isFromTrustedProxy(context.request.headers),
      });

      switch (result.status) {
        case "started":
          return toStartUploadDto(result);
        case "empty_file":
          throw errors.BAD_REQUEST({ data: { reason: "empty_file" } });
        case "file_too_large":
          throw errors.PAYLOAD_TOO_LARGE({
            data: {
              reason: "file_too_large",
              maxSizeBytes: result.maxSizeBytes,
            },
          });
        case "unsupported_type":
          throw errors.UNSUPPORTED_MEDIA_TYPE({
            data: { reason: "unsupported_type" },
          });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS({ data: { reason: "rate_limited" } });
        case "too_many_pending":
          throw errors.TOO_MANY_REQUESTS({
            data: { reason: "too_many_pending" },
          });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  complete: v1.uploads.complete
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await completeUpload({
        userId: context.principal.userId,
        uploadId: input.uploadId,
      });

      switch (result.status) {
        case "ready":
          return toCompleteUploadDto(result.upload);
        case "not_found":
          throw errors.NOT_FOUND();
        case "bytes_not_there":
          throw errors.CONFLICT({ data: { reason: "upload_not_found" } });
        case "rejected":
          switch (result.reason) {
            case "empty_file":
              throw errors.BAD_REQUEST({ data: { reason: "empty_file" } });
            case "file_too_large":
              throw errors.PAYLOAD_TOO_LARGE({
                data: {
                  reason: "file_too_large",
                  maxSizeBytes: result.maxSizeBytes,
                },
              });
            default:
              throw errors.UNSUPPORTED_MEDIA_TYPE({
                data: { reason: "unsupported_type" },
              });
          }
        case "store_unavailable":
          throw errors.UPSTREAM_ERROR();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
