import { stripJpeg } from "@/client/shared/images/metadata/strip-jpeg";
import { stripPng } from "@/client/shared/images/metadata/strip-png";
import { stripWebp } from "@/client/shared/images/metadata/strip-webp";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { clientLog } from "@/lib/client-logger";

/**
 * The server refuses a file this far over its limit by the declared size, so it
 * is not read: holding it in memory could kill a phone's tab.
 */
const MAX_READ_BYTES = 5 * MAX_ATTACHMENT_BYTES;
const SIGNATURE_BYTES = 12;

type ImageFormat = "jpeg" | "png" | "webp";

type Stripper = (
  bytes: Uint8Array<ArrayBuffer>
) => Uint8Array<ArrayBuffer>[] | null;

const STRIPPERS: Readonly<Record<ImageFormat, Stripper>> = {
  jpeg: stripJpeg,
  png: stripPng,
  webp: stripWebp,
};

const PNG_SIGNATURE = "\x89PNG\r\n\x1a\n";

/** By the first bytes: a name or a declared type may lie. */
const detectFormat = (header: Uint8Array): ImageFormat | null => {
  const signature = String.fromCharCode(...header);
  if (signature.startsWith("\xff\xd8\xff")) {
    return "jpeg";
  }
  if (signature.startsWith(PNG_SIGNATURE)) {
    return "png";
  }
  const isWebp = signature.startsWith("RIFF") && signature.slice(8) === "WEBP";

  return isWebp ? "webp" : null;
};

/**
 * The picture without the location, camera serial number and other metadata it
 * was saved with; the pixels are not re-encoded. The same object when it is not
 * a JPEG, PNG or WebP, has nothing to remove or is too large to be accepted.
 * Never rejects.
 */
export const removeImageMetadata = async (file: File): Promise<File> => {
  let format: ImageFormat | null = null;
  try {
    const header = await file.slice(0, SIGNATURE_BYTES).arrayBuffer();
    format = detectFormat(new Uint8Array(header));
    if (!format || file.size > MAX_READ_BYTES) {
      return file;
    }
    const parts = STRIPPERS[format](new Uint8Array(await file.arrayBuffer()));
    if (!parts) {
      return file;
    }

    return new File(parts, file.name, {
      type: file.type,
      lastModified: file.lastModified,
    });
  } catch (error) {
    // Never the name or the content. The upload cannot read the file either.
    clientLog.error("Image metadata removal failed", {
      format: format ?? "unknown",
      sizeBytes: file.size,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return file;
  }
};
