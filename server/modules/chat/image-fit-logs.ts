import type { ImageFacts } from "./fit-image-bytes";
import type { FittedImage } from "./image-fit-cache";

type LogContext = { chatId: string; modelId: string };

export const logNote = (
  { chatId, modelId }: LogContext,
  reason: string,
  facts: ImageFacts | null,
  bytes: number
): void => {
  console.warn("[chat-images] image replaced with a note", {
    chatId,
    model: modelId,
    reason,
    width: facts?.width ?? null,
    height: facts?.height ?? null,
    bytes,
  });
};

export const logFitted = (
  image: FittedImage,
  { chatId, modelId }: LogContext,
  durationMs: number
): void => {
  console.info("[chat-images] fitted an image for the model", {
    chatId,
    model: modelId,
    sourceWidth: image.sourceWidth,
    sourceHeight: image.sourceHeight,
    sourceBytes: image.sourceBytes,
    width: image.width,
    height: image.height,
    bytes: image.bytes.byteLength,
    sha: image.sha,
    durationMs,
  });
};
