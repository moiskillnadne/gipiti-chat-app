import {
  buildOrientationTiff,
  readOrientation,
  UPRIGHT_ORIENTATION,
} from "@/client/shared/images/metadata/exif-orientation";

/** "RIFF" (4), size (4), "WEBP" (4). */
const FILE_HEADER_BYTES = 12;
/** Type (4) and size (4). */
const CHUNK_HEADER_BYTES = 8;
const VP8X_FLAGS_OFFSET = CHUNK_HEADER_BYTES;
const EXIF_FLAG = 0x08;
const XMP_FLAG = 0x04;
const EXIF_PREFIX = "Exif\0\0";

/** The chunks of the picture itself: image, alpha, animation, colour profile. */
const KEPT_CHUNKS: ReadonlySet<string> = new Set([
  "VP8 ",
  "VP8L",
  "VP8X",
  "ALPH",
  "ANIM",
  "ANMF",
  "ICCP",
]);

/** An EXIF chunk that says how to turn the picture and nothing else. */
const buildOrientationChunk = (
  orientation: number
): Uint8Array<ArrayBuffer> => {
  const tiff = buildOrientationTiff(orientation);
  const chunk = new Uint8Array(CHUNK_HEADER_BYTES + tiff.length);
  chunk.set(new TextEncoder().encode("EXIF"));
  new DataView(chunk.buffer).setUint32(4, tiff.length, true);
  chunk.set(tiff, CHUNK_HEADER_BYTES);

  return chunk;
};

/** The orientation of an EXIF payload, which some writers prefix as in JPEG. */
const readChunkOrientation = (payload: Uint8Array): number => {
  const isPrefixed = [...EXIF_PREFIX].every(
    (character, index) => payload[index] === character.charCodeAt(0)
  );

  return readOrientation(
    isPrefixed ? payload.subarray(EXIF_PREFIX.length) : payload
  );
};

/** A copy of the VP8X chunk whose EXIF and XMP flags tell what is left. */
const toUpdatedFlags = (
  chunk: Uint8Array<ArrayBuffer>,
  hasExif: boolean
): Uint8Array<ArrayBuffer> => {
  const copy = chunk.slice();
  if (copy.length > VP8X_FLAGS_OFFSET) {
    const kept = copy[VP8X_FLAGS_OFFSET] & ~(EXIF_FLAG | XMP_FLAG);
    copy[VP8X_FLAGS_OFFSET] = hasExif ? kept | EXIF_FLAG : kept;
  }

  return copy;
};

/**
 * A WebP without its metadata: EXIF (only the orientation is written back),
 * XMP, unknown chunks and everything after the RIFF size. `null` when there is
 * nothing to remove. A damaged file is cut as far as it can be read. The caller
 * has checked the signature.
 */
export const stripWebp = (
  bytes: Uint8Array<ArrayBuffer>
): Uint8Array<ArrayBuffer>[] | null => {
  if (bytes.length < FILE_HEADER_BYTES) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileEnd = Math.min(
    CHUNK_HEADER_BYTES + view.getUint32(4, true),
    bytes.length
  );
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let flagsIndex = -1;
  let hasSeenExif = false;
  let hasExif = false;
  let offset = FILE_HEADER_BYTES;

  while (offset + CHUNK_HEADER_BYTES <= fileEnd) {
    const type = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    // An odd chunk is followed by a padding byte.
    const end = Math.min(
      offset + CHUNK_HEADER_BYTES + size + (size % 2),
      fileEnd
    );
    if (KEPT_CHUNKS.has(type)) {
      if (type === "VP8X") {
        flagsIndex = chunks.length;
      }
      chunks.push(bytes.subarray(offset, end));
    } else if (type === "EXIF" && !hasSeenExif) {
      hasSeenExif = true;
      const orientation = readChunkOrientation(
        bytes.subarray(
          offset + CHUNK_HEADER_BYTES,
          Math.min(offset + CHUNK_HEADER_BYTES + size, fileEnd)
        )
      );
      if (orientation !== UPRIGHT_ORIENTATION) {
        chunks.push(buildOrientationChunk(orientation));
        hasExif = true;
      }
    }
    offset = end;
  }

  const chunkBytes = chunks.reduce((total, chunk) => total + chunk.length, 0);
  if (!hasExif && FILE_HEADER_BYTES + chunkBytes === bytes.length) {
    return null;
  }
  if (flagsIndex !== -1) {
    chunks[flagsIndex] = toUpdatedFlags(chunks[flagsIndex], hasExif);
  }
  const header = bytes.slice(0, FILE_HEADER_BYTES);
  // The size counts everything after itself, "WEBP" included.
  new DataView(header.buffer).setUint32(4, chunkBytes + 4, true);

  return [header, ...chunks];
};
