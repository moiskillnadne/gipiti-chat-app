import { detectCameraType } from "@/client/shared/images/detect-camera-type";
import {
  encodeImage,
  hasTransparency,
} from "@/client/shared/images/encode-image";
import { removeImageMetadata } from "@/client/shared/images/metadata/remove-image-metadata";
import { readJpegSize } from "@/client/shared/images/read-jpeg-size";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { toSafeExtension } from "@/lib/attachments/safe-file-extension";
import { clientLog } from "@/lib/client-logger";

const CONVERSION_TIMEOUT_MS = 30_000;
/** A larger JPEG is a camera photo, worth re-encoding before a slow upload. */
const JPEG_COMPRESSION_THRESHOLD_BYTES = 1_500_000;
/** A re-encoded JPEG is used only when it is at most this share of the original. */
const JPEG_MAX_KEPT_SHARE = 0.8;
/** A JPEG is decoded whole: above this a phone's tab may die (48 MP passes). */
const JPEG_MAX_DECODE_PIXELS = 50_000_000;
/** A more elongated JPEG (a long screenshot, a panorama) is sent as it is. */
const JPEG_MAX_SIDE_RATIO = 2.5;
/** How much of a file is searched for its size. */
const JPEG_HEADER_BYTES = 512 * 1024;

const JPEG_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/jpg"]);
const JPEG_EXTENSIONS: ReadonlySet<string> = new Set([".jpg", ".jpeg"]);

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
  "image/tiff",
  ...HEIF_TYPES,
]);
const TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

/** The type the browser gives, lower-cased; empty when it gives none of its own. */
const getDeclaredType = (file: File): string => {
  const declaredType = file.type.toLowerCase();

  return declaredType === "application/octet-stream" ? "" : declaredType;
};

/**
 * The type of a picture that needs converting, else `null`. The extension counts
 * only when the browser gives no type of its own.
 */
const getConvertibleType = (file: File): string | null => {
  const declaredType = getDeclaredType(file);
  if (declaredType) {
    return CONVERTIBLE_TYPES.has(declaredType) ? declaredType : null;
  }

  return TYPE_BY_EXTENSION[toSafeExtension(file.name)] ?? null;
};

/** A JPEG photo large enough to be re-encoded. */
const isLargeJpeg = (file: File): boolean => {
  if (file.size <= JPEG_COMPRESSION_THRESHOLD_BYTES) {
    return false;
  }
  const declaredType = getDeclaredType(file);

  return declaredType
    ? JPEG_TYPES.has(declaredType)
    : JPEG_EXTENSIONS.has(toSafeExtension(file.name));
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

const toFile = (blob: Blob, name: string, source: File): File =>
  new File([blob], name, {
    type: blob.type,
    lastModified: source.lastModified,
  });

/** Phone photos are rotated by EXIF, which the canvas drops: apply it here. */
const decodeImage = (file: File): Promise<ImageBitmap> =>
  createImageBitmap(file, { imageOrientation: "from-image" });

const convertImage = async (file: File, sourceType: string): Promise<File> => {
  const bitmap = await decodeImage(file);
  try {
    const blob = await encodeSendable(bitmap, sourceType);
    const extension = blob.type === "image/png" ? ".png" : ".jpg";

    return toFile(blob, toConvertedName(file.name, extension), file);
  } finally {
    bitmap.close();
  }
};

/** Judged from the header, so a picture that is left alone is never decoded. */
const isSafeToCompress = async (file: File): Promise<boolean> => {
  const header = await file.slice(0, JPEG_HEADER_BYTES).arrayBuffer();
  const size = readJpegSize(new Uint8Array(header));
  if (!size) {
    return false;
  }
  const longSide = Math.max(size.width, size.height);
  const shortSide = Math.min(size.width, size.height);

  return (
    size.width * size.height <= JPEG_MAX_DECODE_PIXELS &&
    longSide <= shortSide * JPEG_MAX_SIDE_RATIO
  );
};

/** The original file, unless re-encoding saves at least a fifth of it. */
const compressJpeg = async (file: File): Promise<File> => {
  if (!(await isSafeToCompress(file))) {
    return file;
  }
  const bitmap = await decodeImage(file);
  try {
    const blob = await encodeImage(bitmap, "image/jpeg");
    if (blob.size > file.size * JPEG_MAX_KEPT_SHARE) {
      return file;
    }
    const name = JPEG_EXTENSIONS.has(toSafeExtension(file.name))
      ? file.name
      : toConvertedName(file.name, ".jpg");

    return toFile(blob, name, file);
  } finally {
    bitmap.close();
  }
};

/**
 * A conversion that never settles would block the queue for the whole tab. A
 * late one is ignored: the race handles its outcome, and it closes its bitmap.
 */
const convertInTime = async (conversion: Promise<File>): Promise<File> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ImageConversionTimeoutError()),
      CONVERSION_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([conversion, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const convertOrKeep = async (
  file: File,
  sourceType: string | null
): Promise<File> => {
  try {
    return await convertInTime(
      sourceType ? convertImage(file, sourceType) : compressJpeg(file)
    );
  } catch (error) {
    // Never the name: the server refuses the original with its own text.
    clientLog.error("Image conversion failed", {
      mediaType: sourceType ?? "image/jpeg",
      extension: toSafeExtension(file.name),
      sizeBytes: file.size,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return file;
  }
};

/** The file under another type, with the same bytes, name and date. */
const toRetypedFile = (file: File, type: string): File =>
  new File([file], file.name, { type, lastModified: file.lastModified });

let conversionQueue: Promise<unknown> = Promise.resolve();

/** The queued conversion of a file that needs one, else `null`. */
const queueConversion = (
  file: File,
  cameraType: string | null
): Promise<File> | null => {
  const sourceType = cameraType ?? getConvertibleType(file);
  if (!(sourceType || isLargeJpeg(file))) {
    return null;
  }
  // A failed conversion sends the source, so it must say what it really is.
  const source = cameraType ? toRetypedFile(file, cameraType) : file;
  const conversion = conversionQueue.then(() =>
    convertOrKeep(source, sourceType)
  );
  // The next picture waits for this one whether it succeeded or not.
  conversionQueue = Promise.allSettled([conversion]);

  return conversion;
};

/**
 * Turns a WebP, AVIF, HEIC or TIFF picture into a JPEG (or PNG, when
 * transparent) that the chat accepts, and re-encodes a large JPEG photo to a
 * smaller one. HEIC, AVIF and TIFF are told by their first bytes too, and one
 * that cannot be converted comes back under its real type, for the server to
 * refuse. A file that is sent as it was picked (any other file, a picture that
 * is not worth re-encoding or that the browser cannot convert) only loses its
 * metadata, see `removeImageMetadata`; it comes back as the same object when
 * there is none. Rejects only when that removal fails. Pictures are converted
 * one at a time, so several large photos do not exhaust a phone's memory.
 */
export const toSendableImage = async (file: File): Promise<File> => {
  const cameraType = await detectCameraType(file);
  const conversion = queueConversion(file, cameraType);
  const sent = conversion ? await conversion : file;

  // What the canvas wrote has no metadata; the original still has its own.
  return sent === file ? removeImageMetadata(file) : sent;
};
