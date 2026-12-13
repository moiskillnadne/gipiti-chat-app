import type { FilePart } from "ai";

/**
 * The top-level media type. The AI SDK deprecated the `{ type: "image" }` model
 * message part and rewrites it to a `file` part with this exact media type when
 * none is given, so a part built here sends the same request without the
 * `AISDK_DEP_IMAGE_CONTENT_PART` warning.
 */
const GENERIC_IMAGE_MEDIA_TYPE = "image";

/**
 * An image the model reads by URL. Only the URL is known at the call sites, so
 * the media type is the top-level `"image"` on purpose (what the SDK sent
 * before); a subtype is never guessed from the extension.
 */
export const buildImageUrlPart = (imageUrl: string): FilePart => ({
  type: "file",
  mediaType: GENERIC_IMAGE_MEDIA_TYPE,
  data: { type: "url", url: new URL(imageUrl) },
});

/**
 * An image the model gets as bytes. Without a known media type the top-level
 * `"image"` is used and the SDK detects the real subtype from the bytes.
 */
export const buildImageDataPart = (
  bytes: Uint8Array,
  mediaType?: string
): FilePart => ({
  type: "file",
  mediaType: mediaType ?? GENERIC_IMAGE_MEDIA_TYPE,
  data: { type: "data", data: bytes },
});
