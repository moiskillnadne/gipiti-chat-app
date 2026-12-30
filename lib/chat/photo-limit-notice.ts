import { getMaxSourceImages, isImageGenerationModel } from "@/lib/ai/models";
import type { Attachment } from "@/lib/types";

/** A key of `chat.input.photoLimit` and its values. */
export type PhotoLimitNotice =
  | { key: "firstOnly"; values: { count: number } }
  | { key: "lastOnly" }
  | { key: "textOnly" };

/**
 * What to tell the user when an image model will not take all the attached
 * photos; null when it takes them all, and for other kinds of model. "First" and
 * "last" are in the order of the tiles, which is the order that is sent.
 */
export const getPhotoLimitNotice = (
  modelId: string,
  attachments: Attachment[]
): PhotoLimitNotice | null => {
  if (!isImageGenerationModel(modelId)) {
    return null;
  }
  const photoCount = attachments.filter(({ contentType }) =>
    contentType?.startsWith("image/")
  ).length;
  const maxPhotos = getMaxSourceImages(modelId);
  if (photoCount <= maxPhotos) {
    return null;
  }
  if (maxPhotos === 0) {
    return { key: "textOnly" };
  }
  return maxPhotos === 1
    ? { key: "lastOnly" }
    : { key: "firstOnly", values: { count: maxPhotos } };
};
