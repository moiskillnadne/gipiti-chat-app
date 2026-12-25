import {
  encodeImage,
  hasTransparency,
} from "@/client/shared/images/encode-image";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { toSafeExtension } from "@/lib/attachments/safe-file-extension";
import { clientLog } from "@/lib/client-logger";

const CONVERSION_TIMEOUT_MS = 30_000;

class ImageConversionTimeoutError extends Error {
  constructor() {
    super(`Image conversion took over ${CONVERSION_TIMEOUT_MS} ms`);
    this.name = "ImageConversionTimeoutError";
  }
}

const HEIF_TYPES: ReadonlySet<string> = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);
const CONVERTIBLE_TYPES: ReadonlySet<string> = new Set([
  "image/webp",
  "image/avif",
  ...HEIF_TYPES,
]);
const TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

/**
 * The type of a picture that needs converting, else `null`. The extension counts
 * only when the browser gives no type of its own.
 */
const getConvertibleType = (file: File): string | null => {
  const declaredType = file.type.toLowerCase();
  if (declaredType && declaredType !== "application/octet-stream") {
    return CONVERTIBLE_TYPES.has(declaredType) ? declaredType : null;
  }

  return TYPE_BY_EXTENSION[toSafeExtension(file.name)] ?? null;
};

/**
 * Whether a file is still a picture of a type that needs converting: true for a
 * sent file means the browser could not convert it.
 */
export const isUnconvertedImage = (file: File): boolean =>
  getConvertibleType(file) !== null;

const toConvertedName = (name: string, extension: string): string => {
  const hasExtension = toSafeExtension(name).startsWith(".");
  const stem = hasExtension ? name.slice(0, name.lastIndexOf(".")) : name;

  return `${stem}${extension}`;
};

/** PNG keeps transparency unless it would be too large to attach. */
const encodeSendable = async (
  bitmap: ImageBitmap,
  sourceType: string
): Promise<Blob> => {
  // HEIC is a camera format: no need to probe it for transparency.
  if (!HEIF_TYPES.has(sourceType) && hasTransparency(bitmap)) {
    const png = await encodeImage(bitmap, "image/png");
    if (png.size <= MAX_ATTACHMENT_BYTES) {
      return png;
    }
  }

  return encodeImage(bitmap, "image/jpeg");
};

const convertImage = async (file: File, sourceType: string): Promise<File> => {
  const bitmap = await createImageBitmap(file);
  try {
    const blob = await encodeSendable(bitmap, sourceType);
    const extension = blob.type === "image/png" ? ".png" : ".jpg";

    return new File([blob], toConvertedName(file.name, extension), {
      type: blob.type,
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close();
  }
};

/**
 * A conversion that never settles would block the queue for the whole tab. A
 * late one is ignored: the race handles its outcome, and it closes its bitmap.
 */
const convertInTime = async (file: File, sourceType: string): Promise<File> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ImageConversionTimeoutError()),
      CONVERSION_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([convertImage(file, sourceType), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const convertOrKeep = async (file: File, sourceType: string): Promise<File> => {
  try {
    return await convertInTime(file, sourceType);
  } catch (error) {
    // Never the name: the server refuses the original with its own text.
    clientLog.error("Image conversion failed", {
      mediaType: sourceType,
      extension: toSafeExtension(file.name),
      sizeBytes: file.size,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return file;
  }
};

let conversionQueue: Promise<unknown> = Promise.resolve();

/**
 * Turns a WebP, AVIF or HEIC picture into a JPEG (or PNG, when transparent) that
 * the chat accepts. Any other file, and a picture the browser cannot convert,
 * comes back as the same object. Never rejects. Pictures are converted one at a
 * time, so several large photos do not exhaust a phone's memory.
 */
export const toSendableImage = (file: File): Promise<File> => {
  const sourceType = getConvertibleType(file);
  if (!sourceType) {
    return Promise.resolve(file);
  }
  const conversion = conversionQueue.then(() =>
    convertOrKeep(file, sourceType)
  );
  // The next picture waits for this one whether it succeeded or not.
  conversionQueue = Promise.allSettled([conversion]);

  return conversion;
};
